<script setup lang="ts">
import dayjs from "dayjs";
import { computed, onMounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import {
  providerApi,
  type Category,
  type HistoryDevice,
  type ProviderSourceError,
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
  rangeHours,
  toApiDate,
  todayRange,
} from "@/utils/format";
import GpsDataHistoryDrawer from "./GpsDataHistoryDrawer.vue";
import {
  driverText,
  num,
  receiveDelay,
  str,
  typeColor,
  type GpsItem,
} from "./gpsHistory";
import { receiveDelayColor, receiveDelayFill } from "./dlt";
import { dateOnly, durationText, timeMs } from "./lastStatus";

/** Sort values: numbers compare as numbers, blanks always last */
const byNum = (a: unknown, b: unknown) =>
  (num(a) ?? Infinity) - (num(b) ?? Infinity);
const byText = (a: unknown, b: unknown) =>
  !str(a) ? 1 : !str(b) ? -1 : str(a).localeCompare(str(b), "th", { numeric: true });

/** FEL rows have event_code + driver card (track1 / track2); FEP rows ClassNumberChar + track3 */
const columns = (fep: boolean) =>
  [
    {
      title: "recordTime",
      key: "recordTime",
      sort: (a: unknown, b: unknown) =>
        dayjs(str(a)).valueOf() - dayjs(str(b)).valueOf(),
    },
    { title: "record_no", key: "record_no", sort: byNum },
    {
      title: fep ? "gpsHistory.col.typeFep" : "gpsHistory.col.type",
      key: "type_data",
      sort: byText,
    },
    {
      title: "gpsHistory.col.position",
      key: "position",
      value: (r: GpsItem) => (hasPosition(r) ? `${coord(r.lat)}, ${coord(r.lon)}` : ""),
      sort: byText,
    },
    { title: "gpsHistory.col.speed", key: "speed", sort: byNum },
    { title: "gpsHistory.col.engine", key: "engine_status", sort: byNum },
    { title: "gpsHistory.col.mileage", key: "mileage", sort: byNum },
    {
      title: fep ? "gpsHistory.col.card" : "gpsHistory.col.driver",
      key: "driver",
      value: (r: GpsItem) => driverOf(r),
      sort: byText,
    },
    {
      title: "gpsHistory.col.delay",
      key: "delay",
      value: (r: GpsItem) => receiveDelay(r),
      sort: byNum,
    },
    { title: "", key: "view", align: "end" as const, sortable: false },
  ].map((h) => ({ sortable: true, ...h, title: tr(h.title) }));

type Quick = "1h" | "6h" | "24h" | "custom";
const QUICK_HOURS: Record<Exclude<Quick, "custom">, number> = {
  "1h": 1,
  "6h": 6,
  "24h": 24,
};
const PAGE_SIZE = 100;

const { t } = useI18n();
const { item: menuItem } = usePermission();
const { loading, error, run } = useLoader();

const categories = ref<Category[]>([]);
const sourceErrors = ref<ProviderSourceError[]>([]);
const categoryId = ref<string>();
const device = ref<HistoryDevice>();
const [from, to] = defaultRange(1).map((v) => ref(v));

// ---- Categories (deleted ones hidden); each holds FEL (Lite) and/or FEP (Pro) devices
const activeCategories = computed(() =>
  categories.value.filter((c) => !c.deleted),
);
const devicesOf = (c?: Category): HistoryDevice[] => [
  ...(c?.FEL ?? []),
  ...(c?.FEP ?? []),
];
const category = computed(() =>
  categories.value.find((c) => c.categoryId === categoryId.value),
);
const devices = computed(() => devicesOf(category.value));
/** equipmentType box only for categories with FEL devices */
const hasFel = computed(() => !!category.value?.FEL?.length);
watch(categoryId, () => (device.value = undefined));

/** FEL devices have an equipmentType; FEP devices only a serial */
const equipmentOf = (d?: HistoryDevice) =>
  d && "equipmentType" in d ? d.equipmentType : "";
const plateOf = (d?: HistoryDevice) =>
  d && "dltPlateNo" in d ? d.dltPlateNo : "";
const deviceTitle = (d: HistoryDevice) =>
  [d.serialNumber, plateOf(d)].filter(Boolean).join(" · ");
/** Header line: "serial · plate · equipmentType" (FEL) or "serial · FE Pro" (FEP) */
const deviceInfo = (d: HistoryDevice) =>
  (equipmentOf(d)
    ? [d.serialNumber, plateOf(d), equipmentOf(d)]
    : [d.serialNumber, t("gpsHistory.fePro")]
  )
    .filter(Boolean)
    .join(" · ");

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
    !!categoryId.value &&
    !!device.value &&
    !!from.value &&
    !!to.value &&
    rangeHours(from.value, to.value) <= MAX_RANGE_HOURS,
);

// ---- Search: items as the API sent them, newest first
const items = ref<GpsItem[]>([]);
const searched = ref<HistoryDevice>();
const isFep = computed(() => !!searched.value && !equipmentOf(searched.value));
const headers = computed(() => columns(isFep.value));

async function load() {
  if (!categoryId.value || !device.value) {
    error.value = t("monitoring.selectProviderDevice");
    return;
  }
  if (rangeHours(from.value, to.value) > MAX_RANGE_HOURS) {
    error.value = t("monitoring.rangeTooLong", { hours: MAX_RANGE_HOURS });
    return;
  }
  const d = device.value;
  const res = await run(() =>
    providerApi.history({
      categoryId: categoryId.value!,
      // FEP devices only have a serial
      equipmentType: equipmentOf(d) || undefined,
      serialNumber: d.serialNumber,
      start: toApiDate(from.value),
      end: toApiDate(to.value),
    }),
  );
  if (!res) return;
  items.value = [...(res.items ?? [])].sort(
    (a, b) =>
      dayjs(str(b.recordTime)).valueOf() - dayjs(str(a.recordTime)).valueOf(),
  );
  searched.value = d;
  typeFilter.value = "all";
  page.value = 1;
}

// ---- type_data filter
const typeFilter = ref("all");
const typeOptions = computed(() => {
  const counts = new Map<string, number>();
  for (const r of items.value) {
    const k = str(r.type_data) || "-";
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return [
    {
      title: `${t("gpsHistory.allTypes")} (${items.value.length})`,
      value: "all",
    },
    ...[...counts].map(([k, n]) => ({ title: `${k} (${n})`, value: k })),
  ];
});
const filtered = computed(() =>
  typeFilter.value === "all"
    ? items.value
    : items.value.filter((r) => (str(r.type_data) || "-") === typeFilter.value),
);
watch(typeFilter, () => (page.value = 1));

// ---- Paging on the page (the API returns the whole range)
const page = ref(1);
const pageCount = computed(() =>
  Math.max(1, Math.ceil(filtered.value.length / PAGE_SIZE)),
);
// Column sort: the table sorts the whole filtered list, then shows `page`
const sortBy = ref<{ key: string; order: "asc" | "desc" }[]>([]);
watch(sortBy, () => (page.value = 1));

// ---- Cell text
const coord = (v: unknown) => num(v)?.toFixed(5) ?? "";
const mapsUrl = (r: GpsItem) =>
  `https://www.google.com/maps?q=${num(r.lat)},${num(r.lon)}`;
const hasPosition = (r: GpsItem) => num(r.lat) != null && num(r.lon) != null;
const driverOf = (r: GpsItem) =>
  isFep.value
    ? str(r.track3)
    : driverText(r, (v) => t("gpsHistory.expires", { v }));
/** Second line under the type chip: event_code (FEL) or ClassNumberChar (FEP) */
const subCodeOf = (r: GpsItem) =>
  isFep.value ? str(r.ClassNumberChar) : str(r.event_code);
const delayOf = (r: GpsItem) => {
  const d = receiveDelay(r);
  return d == null ? "—" : durationText(d);
};

// ---- Detail drawer
const drawer = ref(false);
const selected = ref<GpsItem>();
function openRow(r: GpsItem) {
  selected.value = r;
  drawer.value = true;
}
const rowProps = ({ item }: { item: GpsItem }) => {
  // Same receive-delay bands/colors as the Excel export (5–10 / 10–30 / > 30 min)
  const delay = receiveDelayColor(receiveDelay(item));
  return {
    class: {
      "row--selected": drawer.value && item === selected.value,
      [`row--delay-${delay}`]: !!delay,
    },
  };
};

// ---- Export the API items as is (every field, titled by its key), oldest first
async function exportExcel() {
  if (!items.value.length) return;
  const out = [...items.value].reverse();
  await downloadExcel(
    `${menuItem.value?.name ?? "gps-data-history"}-${searched.value?.serialNumber ?? ""}-${dayjs().format("YYYYMMDD-HHmmss")}.xlsx`,
    exportColumns([], out),
    out,
    // Receive delay highlight, same bands as DLT history (5–10 / 10–30 / > 30 min)
    { rowColor: (r) => receiveDelayFill(receiveDelay(r)) },
  );
}

onMounted(async () => {
  const res = await run(providerApi.historyInfo);
  categories.value = res?.data ?? [];
  sourceErrors.value = res?.errors ?? [];
  categoryId.value ??= activeCategories.value[0]?.categoryId;
});
</script>

<template>
  <div class="d-flex flex-column ga-4">
    <p class="text-medium-emphasis mb-0">{{ t("gpsHistory.subtitle") }}</p>

    <v-alert
      v-for="e in sourceErrors"
      :key="e.source"
      type="warning"
      variant="tonal"
      density="compact"
    >
      {{ e.source }}: {{ e.message }}
    </v-alert>

    <v-card>
      <v-card-text>
        <v-row dense align="start">
          <v-col cols="12" md="auto">
            <div class="text-body-2 text-medium-emphasis mb-1">
              {{ t("gpsHistory.category") }} *
            </div>
            <v-btn-toggle
              v-model="categoryId"
              mandatory
              class="segmented"
              :aria-label="t('gpsHistory.category')"
            >
              <v-btn
                v-for="c in activeCategories"
                :key="c.categoryId"
                :value="c.categoryId"
                variant="text"
              >
                {{ c.categoryName }} ({{ c.categoryId }}) ·
                {{ devicesOf(c).length.toLocaleString() }}
              </v-btn>
            </v-btn-toggle>
          </v-col>
          <v-col cols="12" md>
            <div class="text-body-2 text-medium-emphasis mb-1">
              {{ t("gpsHistory.device") }} *
            </div>
            <v-autocomplete
              v-model="device"
              :items="devices"
              :item-title="deviceTitle"
              return-object
              variant="outlined"
              density="compact"
              :hint="!device ? t('common.required') : undefined"
              :class="{ 'required-empty': !device }"
              persistent-hint
              hide-details="auto"
            />
          </v-col>
          <v-col v-if="hasFel" cols="12" md="3">
            <div class="text-body-2 text-medium-emphasis mb-1">
              equipmentType
            </div>
            <v-text-field
              :model-value="equipmentOf(device) || '—'"
              variant="outlined"
              density="compact"
              class="font-mono"
              readonly
              hide-details
              bg-color="surface-soft"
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
          {{ t("gpsHistory.hint") }}
        </div>
      </v-card-text>
    </v-card>

    <v-card>
      <v-card-text class="d-flex flex-wrap align-center ga-3">
        <div class="flex-grow-1 text-body-1">
          <template v-if="searched">
            <i18n-t keypath="gpsHistory.rows" scope="global" tag="span">
              <template #n
                ><b>{{ filtered.length.toLocaleString() }}</b></template
              >
            </i18n-t>
            <span class="text-medium-emphasis">
              · {{ deviceInfo(searched) }}</span
            >
          </template>
          <span v-else class="text-body-2 text-medium-emphasis">{{
            t("gpsHistory.notSearched")
          }}</span>
        </div>
        <div class="d-flex align-center ga-2">
          <span class="text-body-2 text-medium-emphasis">{{
            t("gpsHistory.col.typeShort")
          }}</span>
          <v-select
            v-model="typeFilter"
            :items="typeOptions"
            density="compact"
            class="type-filter font-mono"
            hide-details
            :disabled="!items.length"
          />
        </div>
        <v-btn
          variant="outlined"
          :disabled="!items.length"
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

      <v-data-table
        :headers="headers"
        v-model:sort-by="sortBy"
        v-model:page="page"
        :items="filtered"
        :items-per-page="PAGE_SIZE"
        :loading="loading"
        :no-data-text="
          searched ? t('dltHistory.noData') : t('gpsHistory.notSearched')
        "
        :row-props="rowProps"
        density="comfortable"
        class="rows"
        hide-default-footer
        hover
      >
        <template #item.recordTime="{ value }">
          <div class="text-no-wrap">{{ dateOnly(str(value)) }}</div>
          <div class="text-caption text-medium-emphasis text-no-wrap">
            {{ timeMs(str(value)) }}
          </div>
        </template>
        <template #item.record_no="{ value }">
          <span class="font-mono">{{ str(value) || "—" }}</span>
        </template>
        <template #item.type_data="{ item }">
          <v-chip
            v-if="str(item.type_data)"
            size="small"
            variant="tonal"
            :color="typeColor(str(item.type_data))"
            class="font-mono font-weight-bold"
          >
            {{ item.type_data }}
          </v-chip>
          <span v-else class="text-medium-emphasis">—</span>
          <div
            v-if="subCodeOf(item)"
            class="font-mono text-caption text-medium-emphasis mt-1"
          >
            {{ subCodeOf(item) }}
          </div>
        </template>
        <template #item.position="{ item }">
          <a
            v-if="hasPosition(item)"
            :href="mapsUrl(item)"
            target="_blank"
            rel="noopener"
            class="font-mono text-primary text-no-wrap"
          >
            {{ coord(item.lat) }}, {{ coord(item.lon) }}
          </a>
          <span v-else class="text-medium-emphasis">—</span>
        </template>
        <template #item.speed="{ value }">
          <span class="text-no-wrap">{{
            num(value) == null ? "—" : t("dltHistory.kmh", { n: num(value) })
          }}</span>
        </template>
        <template #item.engine_status="{ value }">
          <v-chip
            v-if="typeof value === 'boolean' || value === 0 || value === 1"
            size="small"
            variant="tonal"
            :color="value ? 'success' : 'grey'"
            class="font-weight-bold"
          >
            {{ value ? t("common.on") : t("common.off") }}
          </v-chip>
          <span v-else class="text-medium-emphasis">{{
            str(value) || "—"
          }}</span>
        </template>
        <template #item.mileage="{ value }">
          <span class="font-mono">{{
            num(value) == null ? "—" : num(value)!.toLocaleString()
          }}</span>
        </template>
        <template #item.driver="{ item }">
          <span :class="{ 'font-mono': isFep }">{{
            driverOf(item) || "—"
          }}</span>
        </template>
        <template #item.delay="{ item }">
          <span class="delay-text text-medium-emphasis text-no-wrap">{{
            delayOf(item)
          }}</span>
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
      </v-data-table>

      <v-divider />
      <v-card-text class="d-flex flex-wrap align-center ga-3">
        <span class="text-body-2 text-medium-emphasis">
          {{ t("gpsHistory.page", { hours: MAX_RANGE_HOURS, size: PAGE_SIZE }) }}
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
      {{ t("gpsHistory.footnote") }}
    </p>

    <GpsDataHistoryDrawer v-model="drawer" :row="selected" />
  </div>
</template>

<style scoped>
.type-filter {
  min-width: 200px;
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
