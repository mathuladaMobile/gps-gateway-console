<script setup lang="ts">
import dayjs from "dayjs";
import { computed, onMounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { useI18n } from "vue-i18n";
import {
  deviceApi,
  type DLTHistoryPage,
  type DLTHistoryRequest,
  type DLTHistoryResponse,
  type DLTHistorySummary,
  type ProxyList,
} from "@/api";
import DateRangeFields from "@/components/DateRangeFields.vue";
import { useLoader } from "@/composables/useLoader";
import { usePermission } from "@/composables/usePermission";
import { tr } from "@/i18n";
import {
  defaultRange,
  todayRange,
  downloadExcel,
  exportColumns,
  MAX_RANGE_HOURS,
  orDash,
  rangeHours,
  toApiDate,
} from "@/utils/format";
import DltHistoryDrawer from "./DltHistoryDrawer.vue";
import {
  DLT_MAX_PAGE_SIZE,
  DLT_PAGE_SIZES,
  DLT_STATUS,
  dltStatus,
  receiveDelayColor,
  receiveDelayFill,
} from "./dlt";
import {
  sortRows,
  timeValue,
  type SortItem,
  type SortValue,
} from "@/utils/sort";
import { dateOnly, diffText, timeMs } from "./lastStatus";

const headers = [
  { title: "dltHistory.col.recordTime", key: "recordTime" },
  { title: "dltHistory.col.receiveTime", key: "receiveTime" },
  { title: "dltHistory.col.sentTime", key: "sentTime" },
  { title: "dltHistory.col.type", key: "typeLocation" },
  { title: "Unit ID", key: "unitId" },
  { title: "dltHistory.col.driver", key: "driverId" },
  { title: "dltHistory.col.speed", key: "speed", align: "end" as const },
  { title: "col.status", key: "sentStatus" },
  { title: "", key: "view", align: "end" as const, sortable: false },
];

const exportHeaders = [
  { title: "col.recordTime", key: "recordTime" },
  { title: "col.receiveTime", key: "receiveTime" },
  { title: "col.sentTime", key: "sentTime" },
  { title: "col.serialNo", key: "serialNo" },
  { title: "col.plateNo", key: "plateNo" },
  { title: "col.proxyCode", key: "proxyCode" },
  { title: "col.tmId", key: "tmId" },
  { title: "col.type", key: "typeLocation" },
  { title: "Unit ID", key: "unitId" },
  { title: "col.latitude", key: "lat" },
  { title: "col.longitude", key: "lon" },
  { title: "col.speed", key: "speed" },
  { title: "col.course", key: "course" },
  { title: "col.engine", key: "engineStatus" },
  { title: "col.sats", key: "numSats" },
  { title: "col.gsmRssi", key: "gsmRssi" },
  { title: "extPower", key: "extPower" },
  { title: "col.driver", key: "driverId" },
  { title: "col.sentStatus", key: "sentStatus" },
];

type Quick = "1h" | "6h" | "24h" | "custom";
const QUICK_HOURS: Record<Exclude<Quick, "custom">, number> = {
  "1h": 1,
  "6h": 6,
  "24h": 24,
};

const { t } = useI18n();
const { item: menuItem } = usePermission();
const { loading, error, run } = useLoader();

const devices = ref<ProxyList[]>([]);
const mId = ref<number>();
const [from, to] = defaultRange(1).map((v) => ref(v));
const pageSize = ref(DLT_PAGE_SIZES[0]);
const page = ref(1);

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
    mId.value != null &&
    !!from.value &&
    !!to.value &&
    rangeHours(from.value, to.value) <= MAX_RANGE_HOURS,
);

// ---- Search: the filters are frozen on search; paging reuses them
type Filters = Pick<DLTHistoryRequest, "mId" | "start" | "end">;
const applied = ref<Filters>();
const res = ref<DLTHistoryPage>();
/** Every row, newest first; only when the backend does not page */
const allRows = ref<DLTHistoryResponse[]>([]);

const byRecordTime = (a: DLTHistoryResponse, b: DLTHistoryResponse) =>
  dayjs(a.recordTime).valueOf() - dayjs(b.recordTime).valueOf();

async function fetchPage(p: number) {
  const f = applied.value;
  if (!f) return;
  const r = await run(() =>
    deviceApi.dltHistory({
      ...f,
      page: p,
      pageSize: pageSize.value,
      order: apiOrder.value,
    }),
  );
  if (!r || f !== applied.value) return;
  res.value = r;
  page.value = p;
  allRows.value = r.serverPaged ? [] : [...r.items].sort(byRecordTime).reverse();
}

function search() {
  if (mId.value == null) {
    error.value = t("monitoring.selectDevice");
    return;
  }
  if (rangeHours(from.value, to.value) > MAX_RANGE_HOURS) {
    error.value = t("monitoring.rangeTooLong", { hours: MAX_RANGE_HOURS });
    return;
  }
  applied.value = {
    mId: mId.value,
    start: toApiDate(from.value),
    end: toApiDate(to.value),
  };
  fetchPage(1);
}

function goTo(p: number) {
  if (res.value?.serverPaged) fetchPage(p);
  else page.value = p;
}
watch(pageSize, () => {
  if (res.value?.serverPaged) fetchPage(1);
  else page.value = 1;
});

// ---- Column sort. Unpaged backend: over every row, before paging.
// Paged backend: recordTime goes to the API as `order` (whole range);
// other columns can only sort the page that is loaded.
const sortBy = ref<SortItem[]>([]);
const apiOrder = computed(() =>
  sortBy.value[0]?.key === "recordTime" && sortBy.value[0].order === "asc"
    ? "asc"
    : "desc",
);
watch(apiOrder, () => {
  if (res.value?.serverPaged) fetchPage(1);
});
watch(sortBy, () => {
  if (!res.value?.serverPaged) page.value = 1;
});
const sortValue = (r: DLTHistoryResponse, key: string): SortValue => {
  switch (key) {
    case "recordTime":
    case "receiveTime":
    case "sentTime":
      return timeValue(r[key]);
    default:
      return r[key as keyof DLTHistoryResponse] as SortValue;
  }
};

const rows = computed(() => {
  if (!res.value) return [];
  if (res.value.serverPaged)
    return sortRows(res.value.items, sortBy.value, sortValue);
  const start = (page.value - 1) * pageSize.value;
  return sortRows(allRows.value, sortBy.value, sortValue).slice(
    start,
    start + pageSize.value,
  );
});
const total = computed(() => res.value?.total ?? 0);
/** Without a total, a full page means there may be one more */
const pageCount = computed(() => {
  const r = res.value;
  if (r?.serverPaged && !r.hasTotal)
    return page.value + (r.items.length >= pageSize.value ? 1 : 0);
  return Math.max(1, Math.ceil(total.value / pageSize.value));
});

// Counts over the whole range: from the API, or counted here when every row is loaded
const summary = computed<DLTHistorySummary | undefined>(() => {
  if (res.value?.summary) return res.value.summary;
  if (!res.value || res.value.serverPaged) return undefined;
  const n = (s: string) =>
    allRows.value.filter((r) => dltStatus(r.sentStatus) === s).length;
  return { sent: n("sent"), failed: n("failed"), notSent: n("notSent") };
});
const summaryChips = computed(() =>
  (["sent", "failed", "notSent"] as const)
    .filter((k) => summary.value?.[k] != null)
    .map((k) => ({
      key: k,
      color: DLT_STATUS[k].color,
      text: t(`dltHistory.status.${k}`),
      n: summary.value![k]!,
    })),
);

// ---- Header: the searched device and its DLT line
const device = computed(() =>
  devices.value.find((d) => d.mId === applied.value?.mId),
);
const line = computed(() => {
  const r = rows.value[0];
  return r?.proxyCode ? `${r.proxyCode} #${r.tmId}` : "";
});

/** receiveTime − recordTime in seconds; null when either time is missing */
function receiveDelay(r: DLTHistoryResponse) {
  if (!r.receiveTime || !r.recordTime) return null;
  const a = dayjs(r.recordTime);
  const b = dayjs(r.receiveTime);
  return a.isValid() && b.isValid() ? b.diff(a, "millisecond") / 1000 : null;
}

/** "+2 s" from recordTime; "" when either time is missing */
function sinceRecord(r: DLTHistoryResponse, value: string | null | undefined) {
  if (!value || !r.recordTime) return "";
  const a = dayjs(r.recordTime);
  const b = dayjs(value);
  if (!a.isValid() || !b.isValid()) return "";
  return diffText(Math.round(b.diff(a, "millisecond") / 1000));
}

// ---- Detail drawer
const drawer = ref(false);
const selected = ref<DLTHistoryResponse>();
function openRow(r: DLTHistoryResponse) {
  selected.value = r;
  drawer.value = true;
}
const rowProps = ({ item }: { item: DLTHistoryResponse }) => {
  // Same receive-delay bands/colors as the Excel export (5–10 / 10–30 / > 30 min)
  const delay = receiveDelayColor(receiveDelay(item));
  return {
    class: {
      "row--selected": drawer.value && item === selected.value,
      [`row--delay-${delay}`]: !!delay,
    },
  };
};

/** Safety stop for the export loop (2,000 × 500 = 1,000,000 rows) */
const MAX_EXPORT_PAGES = 500;

// ---- Export the whole range, oldest first: order asc, pageSize 2000, page by
// page until total is reached or a page comes back short (no total in the response)
const exporting = ref(false);
async function exportExcel() {
  const f = applied.value;
  if (!f || !res.value) return;
  exporting.value = true;
  try {
    let all: DLTHistoryResponse[] | undefined;
    if (!res.value.serverPaged) all = [...allRows.value].reverse();
    else {
      all = await run(async () => {
        const out: DLTHistoryResponse[] = [];
        for (let p = 1; p <= MAX_EXPORT_PAGES; p++) {
          const r = await deviceApi.dltHistory({
            ...f,
            page: p,
            pageSize: DLT_MAX_PAGE_SIZE,
            order: "asc",
          });
          out.push(...r.items);
          // The API may cap pageSize lower than asked; trust what it says
          const size = Math.min(r.pageSize || DLT_MAX_PAGE_SIZE, DLT_MAX_PAGE_SIZE);
          if (r.items.length < size) break;
          if (r.hasTotal && out.length >= r.total) break;
        }
        return out;
      });
    }
    if (!all?.length) return;
    const rows = all as unknown as Record<string, unknown>[];
    await downloadExcel(
      `${menuItem.value?.name ?? "dlt-history"}-${device.value?.serialNo ?? f.mId}-${dayjs().format("YYYYMMDD-HHmmss")}.xlsx`,
      exportColumns(
        exportHeaders.map((h) => ({ ...h, title: tr(h.title) })),
        rows,
      ),
      rows,
      // Same receive-delay highlight as the table (5–10 / 10–30 / > 30 min)
      {
        rowColor: (r) =>
          receiveDelayFill(receiveDelay(r as unknown as DLTHistoryResponse)),
      },
    );
  } finally {
    exporting.value = false;
  }
}

onMounted(async () => {
  devices.value = (await run(deviceApi.dltHistoryInfo))?.device ?? [];
});

// ?mId=... (e.g. from Device Last Status) selects that device and searches the default range.
// Watched, not read once, because the page is kept alive between visits.
const route = useRoute();
watch(
  () => route.query.mId,
  (v) => {
    const id = Number(v);
    if (typeof v !== "string" || !v || !Number.isFinite(id)) return;
    mId.value = id;
    setQuick("1h");
    search();
  },
  { immediate: true },
);
</script>

<template>
  <div class="d-flex flex-column ga-4">
    <p class="text-medium-emphasis mb-0">{{ t("dltHistory.subtitle") }}</p>
    <v-card>
      <v-card-text>
        <v-row dense align="start">
          <v-col cols="12" md="6" lg="4">
            <v-autocomplete
              v-model="mId"
              :items="devices"
              :item-title="(d: ProxyList) => `${d.serialNo} - ${d.plateNo}`"
              item-value="mId"
              :label="t('dltHistory.device')"
              class="required"
              variant="outlined"
              density="compact"
              :hint="mId == null ? t('common.required') : undefined"
              :class="{ 'required-empty': mId == null }"
              persistent-hint
              hide-details="auto"
            />
          </v-col>
          <DateRangeFields
            v-model:from="from"
            v-model:to="to"
            :max-hours="MAX_RANGE_HOURS"
          />
        </v-row>
        <div class="d-flex flex-wrap align-end ga-4 mt-2">
          <div>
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
          </div>
          <div class="page-size">
            <div class="text-body-2 text-medium-emphasis mb-1">
              {{ t("dltHistory.pageSize") }}
            </div>
            <v-select
              v-model="pageSize"
              :items="DLT_PAGE_SIZES"
              density="compact"
              hide-details
            />
          </div>
          <v-btn
            color="primary"
            height="40"
            :loading="loading && !exporting"
            :disabled="!valid"
            @click="search"
          >
            {{ t("common.find") }}
          </v-btn>
        </div>
        <div class="text-caption text-medium-emphasis mt-3">
          {{ t("dltHistory.hint") }}
        </div>
      </v-card-text>
    </v-card>

    <v-card>
      <v-card-text class="d-flex flex-wrap align-center ga-3">
        <div class="flex-grow-1">
          <div
            v-if="applied"
            class="d-flex flex-wrap align-center ga-2 text-body-1"
          >
            <span class="font-weight-bold font-mono">{{
              device?.serialNo ?? `mId ${applied.mId}`
            }}</span>
            <span v-if="device?.plateNo">{{ device.plateNo }}</span>
            <v-chip
              v-if="device?.categoryId"
              size="small"
              variant="tonal"
              color="primary"
              class="font-weight-bold"
            >
              {{ device.categoryId }}
            </v-chip>
            <span v-if="device?.gpsModelName" class="text-medium-emphasis">{{
              device.gpsModelName
            }}</span>
            <span v-if="line" class="text-medium-emphasis">→ {{ line }}</span>
          </div>
          <div
            v-if="res"
            class="d-flex flex-wrap align-center ga-2 mt-1 text-body-2"
          >
            <i18n-t
              v-if="res.hasTotal || !res.serverPaged"
              keypath="dltHistory.rangeTotal"
              scope="global"
              class="text-medium-emphasis"
              tag="span"
            >
              <template #n
                ><b class="text-high-emphasis">{{
                  total.toLocaleString()
                }}</b></template
              >
            </i18n-t>
            <v-chip
              v-for="c in summaryChips"
              :key="c.key"
              size="small"
              variant="tonal"
              :color="c.color"
              class="font-weight-bold"
            >
              {{ c.text }} {{ c.n.toLocaleString() }}
            </v-chip>
          </div>
          <div v-else class="text-body-2 text-medium-emphasis">
            {{ t("dltHistory.notSearched") }}
          </div>
        </div>
        <v-btn
          variant="outlined"
          :loading="exporting"
          :disabled="!rows.length"
          @click="exportExcel"
        >
          {{ t("dltHistory.exportAll") }}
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

      <!-- -server: sorting and paging are done above -->
      <v-data-table-server
        v-model:sort-by="sortBy"
        :headers="headers.map((h) => ({ ...h, title: tr(h.title) }))"
        :items="rows"
        :items-length="rows.length"
        :items-per-page="-1"
        :loading="loading && !exporting"
        :no-data-text="res ? t('dltHistory.noData') : t('dltHistory.notSearched')"
        :row-props="rowProps"
        density="comfortable"
        class="rows"
        hide-default-footer
        hover
      >
        <template #item.recordTime="{ value }">
          <div class="font-mono text-no-wrap">{{ dateOnly(value) }}</div>
          <div class="font-mono text-caption text-medium-emphasis text-no-wrap">
            {{ timeMs(value) }}
          </div>
        </template>
        <template #item.receiveTime="{ item, value }">
          <template v-if="value">
            <div class="font-mono text-no-wrap">{{ timeMs(value) }}</div>
            <v-chip
              v-if="receiveDelayColor(receiveDelay(item))"
              size="x-small"
              variant="tonal"
              :color="receiveDelayColor(receiveDelay(item))"
              class="delay-text font-mono font-weight-bold mt-1"
            >
              {{ sinceRecord(item, value) }}
            </v-chip>
            <div
              v-else
              class="font-mono text-caption text-medium-emphasis text-no-wrap"
            >
              {{ sinceRecord(item, value) }}
            </div>
          </template>
          <span v-else class="text-medium-emphasis">—</span>
        </template>
        <template #item.sentTime="{ item, value }">
          <template v-if="value">
            <div class="font-mono text-no-wrap">{{ timeMs(value) }}</div>
            <div class="font-mono text-caption text-medium-emphasis text-no-wrap">
              {{ sinceRecord(item, value) }}
            </div>
          </template>
          <span v-else class="text-medium-emphasis">—</span>
        </template>
        <template #item.typeLocation="{ value }">
          <span class="font-mono">{{ orDash(value) }}</span>
        </template>
        <template #item.unitId="{ value }">
          <span class="font-mono text-body-2 text-medium-emphasis">{{
            orDash(value)
          }}</span>
        </template>
        <template #item.driverId="{ value }">
          <span v-if="value?.trim()" class="font-mono">{{ value }}</span>
          <span v-else class="text-medium-emphasis">—</span>
        </template>
        <template #item.speed="{ value }">
          <span class="text-no-wrap">{{
            value == null ? "—" : t("dltHistory.kmh", { n: value })
          }}</span>
        </template>
        <template #item.sentStatus="{ value }">
          <v-chip
            size="small"
            variant="tonal"
            :color="DLT_STATUS[dltStatus(value)].color"
            class="text-no-wrap"
          >
            {{
              dltStatus(value) === "other"
                ? value
                : t(`dltHistory.status.${dltStatus(value)}`)
            }}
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
          {{
            t("dltHistory.page", {
              page,
              pages: pageCount,
              size: pageSize,
            })
          }}
        </span>
        <v-spacer />
        <v-pagination
          :model-value="page"
          :length="pageCount"
          :total-visible="5"
          :disabled="loading"
          density="comfortable"
          variant="outlined"
          active-color="primary"
          size="small"
          @update:model-value="goTo"
        />
      </v-card-text>
    </v-card>

    <p class="text-body-2 text-medium-emphasis mb-0">
      {{ t("dltHistory.footnote") }}
    </p>

    <DltHistoryDrawer v-model="drawer" :row="selected" />
  </div>
</template>

<style scoped>
.page-size {
  width: 120px;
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
