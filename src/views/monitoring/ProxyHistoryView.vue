<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import {
  deviceApi,
  type DestinationSelect,
  type DeviceProxyHistoryResponse,
  type ProxyList,
} from "@/api";
import DataTablePage from "@/components/DataTablePage.vue";
import { useI18n } from "vue-i18n";
import DateRangeFields from "@/components/DateRangeFields.vue";
import SentStatusChip from "@/components/SentStatusChip.vue";
import { useLoader } from "@/composables/useLoader";
import {
  defaultRange,
  MAX_RANGE_HOURS,
  rangeHours,
  retentionMin,
  toApiDate,
} from "@/utils/format";

const headers = [
  { title: "col.recordTime", key: "recordTime" },
  { title: "col.receiveTime", key: "receiveTime" },
  { title: "col.sentTime", key: "sentTime" },
  { title: "col.serialNo", key: "serialNo" },
  { title: "col.plateNo", key: "plateNo" },
  { title: "col.proxy", key: "proxyCode" },
  { title: "col.type", key: "typeLocation" },
  { title: "col.sentStatus", key: "sentStatus" },
  { title: "col.reply", key: "sentMsgReply" },
];

const destinations = ref<DestinationSelect[]>([]);
const devices = ref<ProxyList[]>([]);
const tmId = ref<number>();
const mId = ref<number>();
const [from, to] = defaultRange(1).map((v) => ref(v));
const items = ref<DeviceProxyHistoryResponse[]>([]);
const { loading, error, run } = useLoader();
const { t } = useI18n();
const route = useRoute();

const valid = computed(
  () =>
    tmId.value != null &&
    mId.value != null &&
    !!from.value &&
    !!to.value &&
    rangeHours(from.value, to.value) <= MAX_RANGE_HOURS,
);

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
  items.value = (await run(() => deviceApi.proxyHistory(body))) ?? [];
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
  <DataTablePage
    :headers="headers"
    :items="items"
    :loading="loading"
    :error="error"
    :search-text="$t('common.find')"
    :search-disabled="!valid"
    @search="load"
  >
    <template #filters>
      <v-col cols="12" sm="6" md="3" lg="2">
        <v-select
          v-model="tmId"
          :items="destinations"
          :item-title="(d: DestinationSelect) => `${d.name} (${d.proxyCode})`"
          item-value="tmId"
          :label="$t('common.destination')"
          class="required"
          density="compact"
          :hint="tmId == null ? $t('common.required') : undefined"
          :class="{ 'required-empty': tmId == null }"
          persistent-hint
          hide-details="auto"
        />
      </v-col>
      <v-col cols="12" sm="6" md="3">
        <v-autocomplete
          v-model="mId"
          :items="devices"
          :item-title="(d: ProxyList) => `${d.serialNo} - ${d.plateNo}`"
          item-value="mId"
          :label="$t('common.device')"
          class="required"
          variant="outlined"
          density="compact"
          :hint="mId == null ? $t('common.required') : undefined"
          :class="{ 'required-empty': mId == null }"
          persistent-hint
          hide-details="auto"
        />
      </v-col>
      <DateRangeFields
        v-model:from="from"
        v-model:to="to"
        :min="retentionMin('7D')"
        :max="new Date().toISOString()"
        :max-hours="MAX_RANGE_HOURS"
      />
    </template>
    <template #item.sentStatus="{ value }">
      <SentStatusChip :status="value" />
    </template>
  </DataTablePage>
</template>
