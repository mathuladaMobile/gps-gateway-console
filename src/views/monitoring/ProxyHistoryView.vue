<script setup lang="ts">
import dayjs from "dayjs";
import { computed, onMounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { useI18n } from "vue-i18n";
import {
  deviceApi,
  type DestinationSelect,
  type DeviceProxyHistoryResponse,
  type ProxyList,
} from "@/api";
import DateRangeFields from "@/components/DateRangeFields.vue";
import { useLoader } from "@/composables/useLoader";
import { usePermission } from "@/composables/usePermission";
import { tr } from "@/i18n";
import {
  defaultRange,
  downloadExcel,
  exportColumns,
  MAX_RANGE_HOURS,
  orDash,
  rangeHours,
  toApiDate,
  todayRange,
} from "@/utils/format";
import {
  sortRows,
  timeValue,
  type SortItem,
  type SortValue,
} from "@/utils/sort";
import { dateOnly, durationText, timeMs } from "./lastStatus";
import { receiveDelayColor, receiveDelayFill } from "./dlt";
import ProxyHistoryDrawer from "./ProxyHistoryDrawer.vue";
import {
  driverOf,
  PROXY_SEND_COLOR,
  PROXY_SLOW_SEC,
  receiveDelay,
  sendDelay,
  sendState,
  type ProxySendState,
} from "./proxyHistory";

const headers = [
  { title: "recordTime", key: "recordTime" },
  { title: "proxyHistory.col.destination", key: "destination" },
  { title: "proxyHistory.col.type", key: "typeLocation" },
  { title: "proxyHistory.col.driver", key: "driverId" },
  { title: "proxyHistory.col.receiveTime", key: "receiveTime" },
  { title: "proxyHistory.col.sentTime", key: "sentTime" },
  { title: "proxyHistory.col.delay", key: "delay" },
  { title: "col.status", key: "state" },
  { title: "", key: "view", align: "end" as const, sortable: false },
];

type Quick = "1h" | "6h" | "24h" | "custom";
const QUICK_HOURS: Record<Exclude<Quick, "custom">, number> = {
  "1h": 1,
  "6h": 6,
  "24h": 24,
};
const PAGE_SIZE = 50;

const { t } = useI18n();
const { item: menuItem } = usePermission();
const { loading, error, run } = useLoader();
const route = useRoute();

const destinations = ref<DestinationSelect[]>([]);
const devices = ref<ProxyList[]>([]);
const tmId = ref<number>();
const mId = ref<number>();
const [from, to] = defaultRange(1).map((v) => ref(v));

// ---- Quick ranges: set the dates; editing a date by hand switches to "custom"
const quick = ref<Quick>("1h");
let quickRange = ["", ""];
function setQuick(v: Quick) {
  quick.value = v;
  if (v === "custom") return;
  // 24h = today 00:00–23:59; the others end now
  quickRange = v === "24h" ? todayRange() : defaultRange(QUICK_HOURS[v]);
  [from.value, to.value] = quickRange;
}
setQuick("1h");
watch([from, to], ([f, e]) => {
  if (f !== quickRange[0] || e !== quickRange[1]) quick.value = "custom";
});

const valid = computed(
  () =>
    tmId.value != null &&
    mId.value != null &&
    !!from.value &&
    !!to.value &&
    rangeHours(from.value, to.value) <= MAX_RANGE_HOURS,
);

// ---- Search: rows newest first, each with its state / delay / driver worked out once
type Row = DeviceProxyHistoryResponse & {
  state: ProxySendState;
  delay: number | null;
  /** receiveTime − recordTime (s), drives the row highlight */
  recvDelay: number | null;
  driver: string;
};
const applied = ref<{ mId: number; tmId: number }>();
/** data[] as the API sent it (newest first); exported unchanged */
const apiRows = ref<DeviceProxyHistoryResponse[]>([]);
const allRows = ref<Row[]>([]);
const searched = ref(false);

async function load() {
  if (tmId.value == null || mId.value == null) {
    error.value = t("monitoring.selectDestinationDevice");
    return;
  }
  if (rangeHours(from.value, to.value) > MAX_RANGE_HOURS) {
    error.value = t("monitoring.rangeTooLong", { hours: MAX_RANGE_HOURS });
    return;
  }
  const body = {
    tmId: tmId.value,
    mId: mId.value,
    start: toApiDate(from.value),
    end: toApiDate(to.value),
  };
  const res = await run(() => deviceApi.proxyHistory(body));
  if (!res) return;
  applied.value = { mId: body.mId, tmId: body.tmId };
  apiRows.value = [...res].sort(
    (a, b) => dayjs(b.recordTime).valueOf() - dayjs(a.recordTime).valueOf(),
  );
  allRows.value = apiRows.value.map((r) => ({
    ...r,
    state: sendState(r),
    delay: sendDelay(r),
    recvDelay: receiveDelay(r),
    driver: driverOf(r),
  }));
  filter.value = "all";
  page.value = 1;
  searched.value = true;
}

// ---- Summary cards; a card filters the table
type Filter = "all" | ProxySendState;
const filter = ref<Filter>("all");
const count = (s: ProxySendState) =>
  allRows.value.filter((r) => r.state === s).length;
const avgSent = computed(() => {
  const d = allRows.value
    .filter((r) => (r.state === "sent" || r.state === "slow") && r.delay != null)
    .map((r) => r.delay!);
  return d.length ? d.reduce((a, b) => a + b, 0) / d.length : null;
});
const cards = computed(() => [
  {
    key: "all" as const,
    label: t("proxyHistory.card.all"),
    n: allRows.value.length,
    sub: t("proxyHistory.card.allSub"),
  },
  {
    key: "sent" as const,
    label: t("proxyHistory.state.sent"),
    n: count("sent"),
    sub:
      avgSent.value == null
        ? "—"
        : t("proxyHistory.card.avg", { t: durationText(avgSent.value) }),
  },
  {
    key: "slow" as const,
    label: t("proxyHistory.state.slow"),
    n: count("slow"),
    sub: t("proxyHistory.card.slowSub", { n: PROXY_SLOW_SEC }),
  },
  {
    key: "failed" as const,
    label: t("proxyHistory.state.failed"),
    n: count("failed"),
    sub: "sentStatus = 2",
  },
  {
    key: "notSent" as const,
    label: t("proxyHistory.state.notSent"),
    n: count("notSent"),
    sub: t("proxyHistory.card.notSentSub"),
  },
]);
const cardColor = (k: Filter) =>
  k === "all" || k === "notSent" ? undefined : PROXY_SEND_COLOR[k];

const filtered = computed(() =>
  filter.value === "all"
    ? allRows.value
    : allRows.value.filter((r) => r.state === filter.value),
);
function setFilter(k: Filter) {
  filter.value = filter.value === k ? "all" : k;
  page.value = 1;
}

// ---- Paging on the page (the API returns the whole range)
const page = ref(1);
const pageCount = computed(() =>
  Math.max(1, Math.ceil(filtered.value.length / PAGE_SIZE)),
);
// ---- Column sort over the whole filtered list, before paging
const sortBy = ref<SortItem[]>([]);
watch(sortBy, () => (page.value = 1));
const sortValue = (r: Row, key: string): SortValue => {
  switch (key) {
    case "recordTime":
    case "receiveTime":
    case "sentTime":
      return timeValue(r[key]);
    case "destination":
      return `${r.proxyCode} #${r.tmId}`;
    case "driverId":
      return r.driver;
    case "delay":
      return r.delay;
    case "state":
      return t(`proxyHistory.state.${r.state}`);
    default:
      return r[key as keyof Row] as SortValue;
  }
};
const sorted = computed(() => sortRows(filtered.value, sortBy.value, sortValue));
const rows = computed(() =>
  sorted.value.slice((page.value - 1) * PAGE_SIZE, page.value * PAGE_SIZE),
);

// ---- Header line: the searched device
const device = computed(() =>
  devices.value.find((d) => d.mId === applied.value?.mId),
);
const destinationOf = (id: number) =>
  destinations.value.find((d) => d.tmId === id);
const destinationTitle = (d: DestinationSelect) =>
  [d.name || d.proxyCode, `#${d.tmId}`].join(" · ");

// ---- Detail drawer
const drawer = ref(false);
const selected = ref<Row>();
function openRow(r: Row) {
  selected.value = r;
  drawer.value = true;
}
const rowProps = ({ item }: { item: Row }) => ({
  class: {
    "row--selected": drawer.value && item === selected.value,
    // Receive-delay bands, same as the Excel export (5–10 / 10–30 / > 30 min)
    [`row--delay-${receiveDelayColor(item.recvDelay)}`]:
      !!receiveDelayColor(item.recvDelay),
  },
});

// ---- Export the API data[] as is (every field, titled by its key, in API order), oldest first
async function exportExcel() {
  if (!apiRows.value.length) return;
  const out = [...apiRows.value].reverse() as unknown as Record<string, unknown>[];
  await downloadExcel(
    `${menuItem.value?.name ?? "proxy-history"}-${device.value?.serialNo ?? applied.value?.mId}-${dayjs().format("YYYYMMDD-HHmmss")}.xlsx`,
    exportColumns([], out),
    out,
    // Receive delay highlight, same bands as the table (5–10 / 10–30 / > 30 min)
    {
      rowColor: (r) =>
        receiveDelayFill(
          receiveDelay(r as unknown as DeviceProxyHistoryResponse),
        ),
    },
  );
}

onMounted(async () => {
  const info = await run(deviceApi.proxyHistoryInfo);
  destinations.value = info?.destination ?? [];
  devices.value = info?.device ?? [];
  applyQuery();
});

// Preselect from a link (?mId=&tmId=, e.g. from Proxy Last Status) and search.
// The page is kept alive as a tab, so a later link to it is picked up too.
function applyQuery() {
  const { mId: qm, tmId: qt } = route.query;
  if (typeof qm !== "string" || typeof qt !== "string") return;
  const m = Number(qm);
  const tm = Number(qt);
  if (!devices.value.some((d) => d.mId === m)) return;
  if (!destinations.value.some((d) => d.tmId === tm)) return;
  mId.value = m;
  tmId.value = tm;
  setQuick("1h");
  if (valid.value) load();
}
watch(
  () => [route.query.mId, route.query.tmId],
  () => {
    if (devices.value.length) applyQuery();
  },
);
</script>

<template>
  <div class="d-flex flex-column ga-4">
    <p class="text-medium-emphasis mb-0">{{ t("proxyHistory.subtitle") }}</p>

    <v-card>
      <v-card-text>
        <v-row dense align="start">
          <v-col cols="12" md="8">
            <v-autocomplete
              v-model="mId"
              :items="devices"
              :item-title="(d: ProxyList) => `${d.serialNo} - ${d.plateNo}`"
              item-value="mId"
              :label="t('proxyHistory.device')"
              class="required"
              variant="outlined"
              density="compact"
              :hint="mId == null ? t('common.required') : undefined"
              :class="{ 'required-empty': mId == null }"
              persistent-hint
              hide-details="auto"
            />
          </v-col>
          <v-col cols="12" md="4">
            <v-select
              v-model="tmId"
              :items="destinations"
              :item-title="destinationTitle"
              item-value="tmId"
              :label="t('proxyHistory.destination')"
              class="required"
              density="compact"
              :hint="tmId == null ? t('common.required') : undefined"
              :class="{ 'required-empty': tmId == null }"
              persistent-hint
              hide-details="auto"
            />
          </v-col>
        </v-row>
        <v-row dense align="end" class="mt-1">
          <DateRangeFields
            v-model:from="from"
            v-model:to="to"
            :max-hours="MAX_RANGE_HOURS"
          />
          <v-col cols="12" md="auto">
            <div class="text-body-2 text-medium-emphasis mb-1">
              {{ t("dltHistory.quick") }}
            </div>
            <v-btn-toggle
              :model-value="quick"
              mandatory
              class="segmented"
              :aria-label="t('dltHistory.quick')"
              @update:model-value="setQuick"
            >
              <v-btn value="1h" variant="text">{{
                t("lastStatus.unit.hour", { n: 1 })
              }}</v-btn>
              <v-btn value="6h" variant="text">{{
                t("lastStatus.unit.hour", { n: 6 })
              }}</v-btn>
              <v-btn value="24h" variant="text">{{
                t("lastStatus.unit.hour", { n: 24 })
              }}</v-btn>
              <v-btn value="custom" variant="text">{{
                t("dltHistory.custom")
              }}</v-btn>
            </v-btn-toggle>
          </v-col>
          <v-col cols="12" md="auto">
            <v-btn
              color="primary"
              height="40"
              :loading="loading"
              :disabled="!valid"
              @click="load"
            >
              {{ t("common.find") }}
            </v-btn>
          </v-col>
        </v-row>
        <div class="text-caption text-medium-emphasis mt-3">
          {{ t("proxyHistory.hint") }}
        </div>
      </v-card-text>
    </v-card>

    <div class="cards">
      <v-card
        v-for="c in cards"
        :key="c.key"
        :class="['stat', { 'stat--active': filter === c.key }]"
        :disabled="!searched"
        @click="setFilter(c.key)"
      >
        <v-card-text>
          <div class="text-body-2 text-medium-emphasis">{{ c.label }}</div>
          <div
            :class="[
              'text-h4 font-weight-bold my-1',
              cardColor(c.key) && `text-${cardColor(c.key)}`,
            ]"
          >
            {{ searched ? c.n.toLocaleString() : "—" }}
          </div>
          <div class="text-caption text-medium-emphasis">{{ c.sub }}</div>
        </v-card-text>
      </v-card>
    </div>

    <v-card>
      <v-card-text class="d-flex flex-wrap align-center ga-3">
        <div class="flex-grow-1 text-body-1">
          <i18n-t
            v-if="searched"
            keypath="proxyHistory.showing"
            scope="global"
            tag="span"
          >
            <template #n
              ><b>{{ filtered.length.toLocaleString() }}</b></template
            >
            <template #total>{{ allRows.length.toLocaleString() }}</template>
          </i18n-t>
          <span v-if="searched && device" class="text-medium-emphasis">
            · {{ device.serialNo }} · {{ device.plateNo }}</span
          >
          <span v-if="!searched" class="text-body-2 text-medium-emphasis">{{
            t("proxyHistory.notSearched")
          }}</span>
        </div>
        <v-btn
          variant="outlined"
          :disabled="!allRows.length"
          @click="exportExcel"
        >
          Export Excel
        </v-btn>
      </v-card-text>

      <v-alert
        v-if="error"
        type="error"
        variant="tonal"
        density="compact"
        class="mx-4 mb-2"
        >{{ error }}</v-alert
      >

      <!-- -server: sorting and paging are done above over the whole list -->
      <v-data-table-server
        v-model:sort-by="sortBy"
        :headers="headers.map((h) => ({ ...h, title: tr(h.title) }))"
        :items="rows"
        :items-length="rows.length"
        :items-per-page="-1"
        :loading="loading"
        :no-data-text="
          searched ? t('dltHistory.noData') : t('proxyHistory.notSearched')
        "
        :row-props="rowProps"
        density="comfortable"
        class="rows"
        hide-default-footer
        hover
      >
        <template #item.recordTime="{ value }">
          <div class="text-no-wrap">{{ dateOnly(value) }}</div>
          <div class="text-caption text-medium-emphasis text-no-wrap">
            {{ timeMs(value) }}
          </div>
        </template>
        <template #item.destination="{ item }">
          <div class="font-mono text-no-wrap">
            {{ item.proxyCode }} #{{ item.tmId }}
          </div>
          <div
            v-if="item.tmType || destinationOf(item.tmId)?.tmType"
            class="text-caption text-medium-emphasis"
          >
            {{ item.tmType || destinationOf(item.tmId)?.tmType }}
          </div>
        </template>
        <template #item.typeLocation="{ value }">
          <span class="font-mono">{{ orDash(value) }}</span>
        </template>
        <template #item.driverId="{ item }">
          <span class="font-mono">{{ item.driver || "—" }}</span>
        </template>
        <template #item.receiveTime="{ item, value }">
          <div class="font-mono text-no-wrap">
            {{ value ? timeMs(value) : "—" }}
          </div>
          <v-chip
            v-if="receiveDelayColor(item.recvDelay)"
            size="x-small"
            variant="tonal"
            :color="receiveDelayColor(item.recvDelay)"
            class="delay-text font-mono font-weight-bold mt-1"
          >
            +{{ durationText(item.recvDelay!) }}
          </v-chip>
        </template>
        <template #item.sentTime="{ value }">
          <span class="font-mono text-no-wrap">{{
            value ? timeMs(value) : "—"
          }}</span>
        </template>
        <template #item.delay="{ item }">
          <span v-if="item.delay == null" class="text-medium-emphasis">—</span>
          <v-chip
            v-else-if="item.delay > PROXY_SLOW_SEC"
            size="small"
            variant="tonal"
            color="warning"
            class="font-weight-bold text-no-wrap"
          >
            {{ durationText(item.delay) }}
          </v-chip>
          <span v-else class="text-medium-emphasis text-no-wrap">{{
            durationText(item.delay)
          }}</span>
        </template>
        <template #item.state="{ item }">
          <v-chip
            size="small"
            variant="tonal"
            :color="PROXY_SEND_COLOR[item.state]"
            class="font-weight-bold text-no-wrap"
          >
            {{ t(`proxyHistory.state.${item.state}`) }}
          </v-chip>
        </template>
        <template #item.view="{ item }">
          <v-btn
            size="small"
            variant="outlined"
            :title="t('dltHistory.viewTitle')"
            @click="openRow(item)"
          >
            {{ t("lastStatus.view") }}
          </v-btn>
        </template>
      </v-data-table-server>

      <v-divider />
      <v-card-text class="d-flex flex-wrap align-center ga-3">
        <span class="text-body-2 text-medium-emphasis">
          {{ t("proxyHistory.page", { page, size: PAGE_SIZE }) }}
        </span>
        <v-spacer />
        <v-pagination
          v-model="page"
          :length="pageCount"
          :total-visible="5"
          density="comfortable"
          variant="outlined"
          active-color="primary"
          size="small"
        />
      </v-card-text>
    </v-card>

    <p class="text-body-2 text-medium-emphasis mb-0">
      {{ t("proxyHistory.footnote") }}
    </p>

    <ProxyHistoryDrawer
      v-model="drawer"
      :row="selected"
    />
  </div>
</template>

<style scoped>
.cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  gap: 16px;
}
.stat {
  border: 1px solid rgb(var(--v-theme-input-border));
  box-shadow: none;
}
.stat--active {
  border: 2px solid rgb(var(--v-theme-primary));
}
.rows :deep(td) {
  vertical-align: top;
  padding-top: 10px !important;
  padding-bottom: 10px !important;
}
.rows :deep(.row--selected td) {
  background: rgba(var(--v-theme-primary), 0.05);
}
</style>
