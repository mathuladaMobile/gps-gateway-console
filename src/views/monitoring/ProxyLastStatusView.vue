<script setup lang="ts">
import dayjs from "dayjs";
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import {
  destinationApi,
  deviceApi,
  type DestinationSelect,
  type ProxyLastState,
  type ProxyLastStatus,
  type ProxyLastStatusSummary,
} from "@/api";
import { useLoader } from "@/composables/useLoader";
import { usePageActive } from "@/composables/usePageActive";
import { usePermission } from "@/composables/usePermission";
import { tr } from "@/i18n";
import { downloadExcel, exportColumns, orDash } from "@/utils/format";
import {
  agoText,
  durationText,
  PROXY_STATE_COLOR,
  proxyLineState,
  secondsSince,
} from "./lastStatus";
import ProxyLastStatusDrawer from "./ProxyLastStatusDrawer.vue";

type StatFilter = "ALL" | ProxyLastState;
type Row = ProxyLastStatus & {
  state: ProxyLastState;
  lag: number | null;
  isEvent: boolean;
};

const PAGE_SIZE = 50;
/** Used until the API sends summary.lagMinutes */
const DEFAULT_LAG_MIN = 10;

const STATES: ProxyLastState[] = ["SENT", "PENDING", "LAG", "FAILED", "NEVER"];
const STATE_COLOR = PROXY_STATE_COLOR;

const headers = [
  { title: "proxyLastStatus.col.device", key: "serialNo" },
  { title: "proxyLastStatus.col.line", key: "proxyCode" },
  { title: "proxyLastStatus.col.recordTime", key: "recordTime" },
  { title: "proxyLastStatus.col.sentTime", key: "sentTime" },
  { title: "proxyLastStatus.col.lag", key: "lag" },
  { title: "col.status", key: "state" },
  { title: "proxyLastStatus.col.reply", key: "sentMsgReply" },
  { title: "", key: "view", sortable: false, align: "end" as const },
];

const exportHeaders = [
  { title: "col.serialNo", key: "serialNo" },
  { title: "col.plateNo", key: "plateNo" },
  { title: "col.gpsModel", key: "gpsModelName" },
  { title: "col.proxyCode", key: "proxyCode" },
  { title: "col.tmId", key: "tmId" },
  { title: "col.type", key: "typeLocation" },
  { title: "col.recordTime", key: "recordTime" },
  { title: "col.sentTime", key: "sentTime" },
  { title: "proxyLastStatus.col.lag", key: "lag" },
  { title: "col.status", key: "state" },
  { title: "col.sentStatus", key: "sentStatus" },
  { title: "col.reply", key: "sentMsgReply" },
  { title: "col.mId", key: "mId" },
  { title: "col.tlId", key: "tlId" },
];

const { t } = useI18n();
const { can, item: menuItem } = usePermission();
const { loading, error, run } = useLoader();

const destinations = ref<DestinationSelect[]>([]);
const destination = ref<DestinationSelect>();
const raw = ref<ProxyLastStatus[]>([]);
const summary = ref<ProxyLastStatusSummary>();
const loadedAt = ref("");
const q = ref("");
const category = ref("ALL");
const model = ref<string | null>(null);
const stat = ref<StatFilter>("ALL");
const page = ref(1);

const timeMs = (v: string | null | undefined) => {
  const d = dayjs(v);
  return v && d.isValid() ? d.format("HH:mm:ss.SSS") : "-";
};
const dateOnly = (v: string | null | undefined) => {
  const d = dayjs(v);
  return v && d.isValid() ? d.format("YYYY-MM-DD") : "-";
};

/** tmType of the line (from the row, else the selected destination), plus typeLocation when it differs */
const lineTypes = (r: { tmType?: string; typeLocation?: string }) =>
  [
    ...new Set(
      [r.tmType || destination.value?.tmType, r.typeLocation].filter(Boolean),
    ),
  ].join(" · ");

// Grouped by proxyCode, then line (the API does not sort)
const destinationItems = computed(() =>
  [...destinations.value]
    .sort((a, b) => a.proxyCode.localeCompare(b.proxyCode) || a.tmId - b.tmId)
    .map((d) => ({
      value: d,
      title: t("proxyLastStatus.destinationOption", {
        code: d.proxyCode,
        type: d.tmType,
        tmId: d.tmId,
        at: timeMs(d.lastsentAt),
      }),
    })),
);

async function load() {
  countdown.value = interval.value;
  if (!destination.value) return;
  const { proxyCode, tmId } = destination.value;
  const res = await run(() =>
    deviceApi.proxyLastStatus({ proxycode: proxyCode, tmId }),
  );
  if (!res) return;
  raw.value = res.data ?? [];
  summary.value = res.summary;
  loadedAt.value = dayjs().format("HH:mm:ss");
}

function onDestination() {
  raw.value = [];
  summary.value = undefined;
  load();
}

onMounted(async () => {
  destinations.value = (await run(destinationApi.list)) ?? [];
});

// Auto refresh: tick every second, reload when the countdown hits 0.
// Paused while loading, with no destination, or when the page / tab is hidden.
const interval = ref(60);
const intervals = computed(() => [
  { title: t("proxyLastStatus.interval.off"), value: 0 },
  { title: t("proxyLastStatus.interval.s30"), value: 30 },
  { title: t("proxyLastStatus.interval.m1"), value: 60 },
  { title: t("proxyLastStatus.interval.m5"), value: 300 },
]);
const intervalText = computed(
  () => intervals.value.find((i) => i.value === interval.value)?.title ?? "",
);
const countdown = ref(interval.value);
// API refresh only while the page is in use (current tab, browser tab visible,
// user not idle); coming back after a pause refreshes at once
const { active } = usePageActive(() => (countdown.value = 1));
/** Ticks every second so the "x ago" texts stay fresh (no API call) */
const now = ref(Date.now());
let timer: ReturnType<typeof setInterval> | undefined;

onMounted(() => {
  timer = setInterval(() => {
    if (document.hidden) return;
    now.value = Date.now();
    if (!active.value) return;
    if (!interval.value || !destination.value || loading.value) return;
    if (--countdown.value <= 0) load();
  }, 1000);
});
onUnmounted(() => clearInterval(timer));
watch(interval, (v) => (countdown.value = v));

const lagMin = computed(() => summary.value?.lagMinutes ?? DEFAULT_LAG_MIN);

// status / lagSec come from the API; worked out here when it doesn't send them
const rows = computed<Row[]>(() =>
  raw.value.map((r) => ({ ...r, ...proxyLineState(r, lagMin.value) })),
);

// Detail drawer. Kept by key so an auto refresh updates the open row.
const drawer = ref(false);
const selectedKey = ref("");
const rowKey = (r: ProxyLastStatus) => `${r.serialNo}|${r.tmId}`;
const selected = computed(() =>
  rows.value.find((r) => rowKey(r) === selectedKey.value),
);
function openRow(r: Row) {
  selectedKey.value = rowKey(r);
  drawer.value = true;
}

const categories = computed(() =>
  [...new Set(rows.value.map((r) => r.categoryId).filter(Boolean))].sort(),
);
// Models offered for the chosen category only
const models = computed(() =>
  [
    ...new Set(
      rows.value
        .filter(
          (r) => category.value === "ALL" || r.categoryId === category.value,
        )
        .map((r) => r.gpsModelName)
        .filter(Boolean),
    ),
  ].sort(),
);
watch(models, (list) => {
  if (model.value && !list.includes(model.value)) model.value = null;
});

const query = computed(() => (q.value ?? "").trim().toLowerCase());
const filtered = computed(
  () => !!query.value || category.value !== "ALL" || !!model.value,
);
// Rows matching search / category / model; the stat cards count these
const base = computed(() =>
  rows.value.filter(
    (r) =>
      (category.value === "ALL" || r.categoryId === category.value) &&
      (!model.value || r.gpsModelName === model.value) &&
      (!query.value ||
        [r.serialNo, r.plateNo, r.customerName].some((v) =>
          v?.toLowerCase().includes(query.value),
        )),
  ),
);
const shown = computed(() =>
  stat.value === "ALL"
    ? base.value
    : base.value.filter((r) => r.state === stat.value),
);
watch([q, category, model, stat], () => (page.value = 1));
const pageCount = computed(() =>
  Math.max(1, Math.ceil(shown.value.length / PAGE_SIZE)),
);

// Counts come from the API summary; with filters they are counted here
const counts = computed(() => {
  // Any field the API leaves out is counted here instead
  const s = filtered.value ? undefined : summary.value;
  const by = (st: ProxyLastState) =>
    base.value.filter((r) => r.state === st).length;
  return {
    ALL: s?.total ?? base.value.length,
    SENT: s?.sent ?? by("SENT"),
    PENDING: s?.pending ?? by("PENDING"),
    LAG: s?.lag ?? by("LAG"),
    FAILED: s?.failed ?? by("FAILED"),
    NEVER: s?.never ?? by("NEVER"),
  };
});

const stats = computed(() =>
  (["ALL", ...STATES] as StatFilter[]).map((key) => ({
    key,
    label: t(`proxyLastStatus.stat.${key}`),
    sub: t(`proxyLastStatus.stat.${key}Sub`, { min: lagMin.value }),
    value: counts.value[key],
    color: key === "ALL" || key === "NEVER" ? undefined : STATE_COLOR[key],
  })),
);

function sentCaption(r: Row) {
  const sec = secondsSince(r.sentTime, now.value);
  const time = timeMs(r.sentTime);
  return sec == null ? time : `${time} · ${agoText(sec)}`;
}

const exporting = ref(false);
async function exportExcel() {
  const stamp = dayjs().format("YYYYMMDD-HHmmss");
  exporting.value = true;
  try {
    // Every field the API sends: the known columns first, then the rest by key
    // (isEvent is a page-only flag, not API data)
    const items = shown.value.map(({ isEvent: _, ...r }) => ({
      ...r,
      state: t(`proxyLastStatus.status.${r.state}`),
    })) as unknown as Record<string, unknown>[];
    await downloadExcel(
      `${menuItem.value?.name ?? "proxy-last-status"}-${stamp}.xlsx`,
      exportColumns(
        exportHeaders.map((h) => ({ ...h, title: tr(h.title) })),
        items,
      ),
      items,
    );
  } finally {
    exporting.value = false;
  }
}
</script>

<template>
  <div class="d-flex flex-column ga-4">
    <div class="d-flex flex-wrap align-center ga-3">
      <p class="text-medium-emphasis mb-0 flex-grow-1">
        {{ t("proxyLastStatus.subtitle") }}
      </p>
      <span class="text-body-2 text-medium-emphasis">
        <template v-if="loadedAt">
          {{ t("proxyLastStatus.updated", { at: loadedAt }) }} ·
        </template>
        {{
          interval
            ? t("proxyLastStatus.autoEvery", { every: intervalText })
            : t("proxyLastStatus.autoOff")
        }}
      </span>
      <v-select
        v-model="interval"
        :items="intervals"
        density="compact"
        hide-details
        class="interval"
      />
      <v-btn
        variant="outlined"
        height="40"
        :loading="loading"
        :disabled="!destination"
        @click="load"
      >
        {{ t("common.refresh") }}
      </v-btn>
    </div>

    <v-card>
      <v-card-text>
        <div class="text-body-2 mb-1">
          {{ t("proxyLastStatus.destination") }} *
        </div>
        <div class="d-flex flex-wrap ga-3">
          <v-select
            v-model="destination"
            :items="destinationItems"
            :placeholder="t('proxyLastStatus.pickDestination')"
            density="compact"
            hide-details
            class="destination"
            @update:model-value="onDestination"
          />
          <v-btn
            color="primary"
            height="40"
            :loading="loading"
            :disabled="!destination"
            @click="load"
          >
            {{ t("common.find") }}
          </v-btn>
        </div>
        <div class="text-caption text-medium-emphasis mt-3">
          {{ t("proxyLastStatus.hint") }}
        </div>
      </v-card-text>
    </v-card>

    <div class="stats">
      <v-card
        v-for="s in stats"
        :key="s.key"
        class="stat"
        :class="{ 'stat--active': stat === s.key }"
        @click="stat = s.key"
      >
        <v-card-text>
          <div class="text-body-2 text-medium-emphasis">{{ s.label }}</div>
          <div
            class="text-h4 font-weight-bold tabular my-2"
            :class="s.color && `text-${s.color}`"
          >
            {{ s.value.toLocaleString() }}
          </div>
          <div class="text-caption text-medium-emphasis">{{ s.sub }}</div>
        </v-card-text>
      </v-card>
    </div>

    <v-card>
      <v-card-text>
        <v-row dense align="end">
          <v-col cols="12" md="5">
            <div class="text-body-2 mb-1">{{ t("lastStatus.search") }}</div>
            <v-text-field
              v-model="q"
              :placeholder="t('lastStatus.searchPlaceholder')"
              prepend-inner-icon="mdi-magnify"
              density="compact"
              clearable
              hide-details
            />
          </v-col>
          <v-col cols="12" sm="auto">
            <div class="text-body-2 mb-1">{{ t("lastStatus.category") }}</div>
            <v-btn-toggle
              v-model="category"
              mandatory
              class="segmented"
              :aria-label="t('lastStatus.category')"
            >
              <v-btn value="ALL" variant="text">{{
                t("lastStatus.allCategories")
              }}</v-btn>
              <v-btn
                v-for="c in categories"
                :key="c"
                :value="c"
                variant="text"
                >{{ c }}</v-btn
              >
            </v-btn-toggle>
          </v-col>
          <v-col cols="12" sm>
            <div class="text-body-2 mb-1">{{ t("lastStatus.gpsModel") }}</div>
            <v-select
              v-model="model"
              :items="[
                { title: t('lastStatus.allModels'), value: null },
                ...models.map((m) => ({ title: m, value: m })),
              ]"
              density="compact"
              hide-details
            />
          </v-col>
        </v-row>
      </v-card-text>
    </v-card>

    <v-card>
      <v-card-text class="d-flex flex-wrap align-center ga-3">
        <div class="text-body-2">
          <i18n-t keypath="proxyLastStatus.info" scope="global">
            <template #shown
              ><b>{{ shown.length.toLocaleString() }}</b></template
            >
            <template #total>{{ counts.ALL.toLocaleString() }}</template>
          </i18n-t>
        </div>
        <v-spacer />
        <v-btn
          v-if="can('export')"
          variant="outlined"
          prepend-icon="mdi-microsoft-excel"
          :disabled="!shown.length"
          :loading="exporting"
          @click="exportExcel"
        >
          {{ t("common.export") }}
        </v-btn>
      </v-card-text>

      <v-card-text v-if="error" class="pt-0">
        <v-alert type="error" variant="tonal" density="compact">{{
          error
        }}</v-alert>
      </v-card-text>

      <v-data-table
        v-model:page="page"
        :headers="headers.map((h) => ({ ...h, title: tr(h.title) }))"
        :items="shown"
        :items-per-page="PAGE_SIZE"
        :loading="loading"
        :no-data-text="
          destination
            ? t('proxyLastStatus.noData')
            : t('proxyLastStatus.pickDestination')
        "
        density="comfortable"
        class="rows"
        hide-default-footer
      >
        <template #item.serialNo="{ item }">
          <div class="font-mono text-no-wrap">{{ item.serialNo }}</div>
          <div class="text-caption text-medium-emphasis text-no-wrap">
            {{ orDash(item.plateNo) }} · {{ orDash(item.gpsModelName) }}
          </div>
        </template>
        <template #item.proxyCode="{ item }">
          <div class="font-mono text-no-wrap">
            {{ item.proxyCode }} #{{ item.tmId }}
          </div>
          <div v-if="lineTypes(item)" class="text-caption text-medium-emphasis">
            {{ lineTypes(item) }}
          </div>
        </template>
        <template #item.recordTime="{ value }">
          <template v-if="value">
            <div class="text-no-wrap">{{ dateOnly(value) }}</div>
            <div class="text-caption text-medium-emphasis">
              {{ timeMs(value) }}
            </div>
          </template>
          <span v-else class="text-medium-emphasis">—</span>
        </template>
        <template #item.sentTime="{ item }">
          <template v-if="item.sentTime">
            <div class="text-no-wrap">{{ dateOnly(item.sentTime) }}</div>
            <div class="text-caption text-medium-emphasis text-no-wrap">
              {{ sentCaption(item) }}
            </div>
          </template>
          <span v-else class="text-medium-emphasis">—</span>
        </template>
        <template #item.lag="{ item }">
          <span
            v-if="item.isEvent"
            class="text-body-2 text-medium-emphasis text-no-wrap"
          >
            {{ t("proxyLastStatus.byEvent") }}
          </span>
          <v-chip
            v-else-if="item.lag"
            size="small"
            variant="tonal"
            :color="item.state === 'LAG' ? 'error' : 'warning'"
            class="font-weight-bold"
          >
            {{ durationText(item.lag) }}
          </v-chip>
          <span v-else-if="item.lag === 0" class="text-body-2 text-success">
            {{ t("proxyLastStatus.noLag") }}
          </span>
          <span v-else class="text-medium-emphasis">—</span>
        </template>
        <template #item.state="{ value }">
          <v-chip
            size="small"
            variant="tonal"
            :color="STATE_COLOR[value as ProxyLastState]"
            class="text-no-wrap"
          >
            {{ t(`proxyLastStatus.status.${value}`) }}
          </v-chip>
        </template>
        <template #item.sentMsgReply="{ value }">
          <div class="font-mono text-body-2 reply">{{ orDash(value) }}</div>
        </template>
        <template #item.view="{ item }">
          <v-btn
            size="small"
            variant="outlined"
            :title="t('proxyLastStatus.viewTitle')"
            @click="openRow(item)"
          >
            {{ t("proxyLastStatus.view") }}
          </v-btn>
        </template>
      </v-data-table>

      <v-divider />
      <v-card-text class="d-flex flex-wrap align-center ga-3">
        <span class="text-body-2 text-medium-emphasis">
          {{ t("proxyLastStatus.page", { page, size: PAGE_SIZE }) }}
        </span>
        <v-spacer />
        <v-pagination
          v-model="page"
          :length="pageCount"
          :total-visible="7"
          density="comfortable"
          variant="outlined"
          active-color="primary"
          size="small"
        />
      </v-card-text>
    </v-card>

    <p class="text-body-2 text-medium-emphasis mb-0">
      {{ t("proxyLastStatus.footnote", { min: lagMin }) }}
    </p>

    <ProxyLastStatusDrawer
      v-model="drawer"
      :row="selected"
      :lag-min="lagMin"
      :now="now"
      :loaded-at="loadedAt"
    />
  </div>
</template>

<style scoped>
.stats {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
  gap: 12px;
}
.stat {
  border: 2px solid transparent;
}
.stat--active {
  border-color: rgb(var(--v-theme-primary));
}
.tabular {
  font-variant-numeric: tabular-nums;
}
.interval {
  flex: 0 0 120px;
}
.destination {
  flex: 0 1 480px;
  min-width: 260px;
}
.segmented {
  height: auto !important;
  padding: 4px;
  gap: 4px;
  border-radius: 10px;
  background: rgb(var(--v-theme-surface-soft));
}
.segmented .v-btn {
  height: 32px !important;
  border-radius: 8px !important;
  font-weight: 400;
  text-transform: none;
}
.segmented .v-btn--active {
  font-weight: 600;
  background: rgb(var(--v-theme-surface));
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08), 0 1px 2px rgba(0, 0, 0, 0.04);
}
.segmented .v-btn--active :deep(.v-btn__overlay) {
  opacity: 0 !important;
}
.reply {
  max-width: 280px;
  white-space: pre-wrap;
  word-break: break-all;
}
.rows :deep(td) {
  vertical-align: top;
  padding-top: 10px !important;
  padding-bottom: 10px !important;
}
</style>
