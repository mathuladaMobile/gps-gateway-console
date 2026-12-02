<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { useDisplay } from "vuetify";
import {
  deviceApi,
  type DeviceTransMonitorResponse,
  type ProxyLastResponse,
  type ProxyLastState,
  type ProxyLastStatus,
} from "@/api";
import { useLoader } from "@/composables/useLoader";
import { orDash } from "@/utils/format";
import {
  agoText,
  dateTimeMs,
  durationText,
  PROXY_STATE_COLOR,
  proxyLineState,
  secondsSince,
  timeMs,
} from "./lastStatus";

type Row = ProxyLastStatus & {
  state: ProxyLastState;
  lag: number | null;
  isEvent: boolean;
};

const props = defineProps<{
  row?: Row;
  /** Lag at or above this (minutes) counts as LAG */
  lagMin: number;
  /** Current time (ms), ticks so the "x ago" texts stay fresh */
  now: number;
  /** Changes on every page reload; the other lines are reloaded with it */
  loadedAt: string;
}>();
const open = defineModel<boolean>({ default: false });

const { t } = useI18n();
const { smAndDown } = useDisplay();
const { loading, error, run } = useLoader();
const info = ref<DeviceTransMonitorResponse>();

// Other lines of the same device: POST /device/transmission/monitoring
async function loadLines() {
  const serial = props.row?.serialNo;
  if (!open.value || !serial) return;
  const res = await run(() => deviceApi.transmission([serial]));
  // Ignore a late answer for a device that is no longer shown
  if (serial !== props.row?.serialNo) return;
  info.value = res?.devices?.find((d) => d.serialNo === serial);
}
watch(
  () => [open.value, props.row?.serialNo, props.loadedAt],
  (now, before) => {
    // A different device: drop the old rows so they never show under the new one
    if (now[1] !== before?.[1]) info.value = undefined;
    loadLines();
  },
  { immediate: true },
);

const lines = computed(() =>
  [...(info.value?.proxy ?? [])]
    .sort((a, b) => a.proxyCode.localeCompare(b.proxyCode) || a.tmId - b.tmId)
    .map((p) => ({
      ...p,
      ...proxyLineState(p as ProxyLastResponse, props.lagMin),
      current: p.tmId === props.row?.tmId,
      sentAgo: secondsSince(p.sentTime, props.now),
    })),
);

const subtitle = computed(() => {
  const r = props.row;
  if (!r) return "";
  return [
    [orDash(r.plateNo), r.provinceName].filter(Boolean).join(" "),
    r.gpsModelName,
    r.mId != null ? `mId ${r.mId}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
});

const deviceRecordText = computed(() => {
  const at = info.value?.recordTime;
  if (!at) return "-";
  const sec = secondsSince(at, props.now);
  return sec == null ? dateTimeMs(at) : `${dateTimeMs(at)} · ${agoText(sec)}`;
});

const details = computed(() => {
  const r = props.row;
  if (!r) return [];
  return [
    {
      label: t("proxyLastStatus.detail.line"),
      value: r.typeLocation
        ? `${r.proxyCode} #${r.tmId} (${r.typeLocation})`
        : `${r.proxyCode} #${r.tmId}`,
    },
    {
      label: t("proxyLastStatus.detail.lineRecordTime"),
      value: dateTimeMs(r.recordTime),
      mono: true,
    },
    {
      label: t("proxyLastStatus.detail.deviceRecordTime"),
      value: deviceRecordText.value,
      mono: true,
    },
    { label: "lagSec", value: orDash(r.lagSec), mono: true },
    { label: "status", value: orDash(r.status), mono: true },
    {
      label: t("proxyLastStatus.detail.sentTime"),
      value: dateTimeMs(r.sentTime),
      mono: true,
    },
    { label: "sentStatus", value: orDash(r.sentStatus), mono: true },
    { label: "derivedId", value: orDash(r.derivedId), mono: true },
    { label: "tlId", value: orDash(r.tlId), mono: true },
    { label: "deviceId", value: orDash(r.deviceId), mono: true },
    { label: "createdAt", value: dateTimeMs(r.createdAt), mono: true },
    { label: "updatedAt", value: dateTimeMs(r.updatedAt), mono: true },
  ];
});

/** sentMsgReply is usually JSON text; indent it when it parses */
const reply = computed(() => {
  const v = props.row?.sentMsgReply;
  if (!v?.trim()) return "-";
  try {
    return JSON.stringify(JSON.parse(v), null, 2);
  } catch {
    return v;
  }
});
</script>

<template>
  <v-navigation-drawer
    v-model="open"
    location="right"
    temporary
    :width="smAndDown ? 360 : 560"
  >
    <template v-if="row">
      <div class="d-flex align-start ga-2 pa-4 pb-2">
        <div class="flex-grow-1">
          <div class="text-h6">
            <span class="font-mono">{{ row.serialNo }}</span> →
            <span class="font-mono">{{ row.proxyCode }} #{{ row.tmId }}</span>
          </div>
          <div class="d-flex flex-wrap align-center ga-2">
            <v-chip
              v-if="row.categoryId"
              size="small"
              variant="tonal"
              color="primary"
              class="font-weight-bold"
            >
              {{ row.categoryId }}
            </v-chip>
            <span class="text-body-2 text-medium-emphasis">{{ subtitle }}</span>
          </div>
          <div class="d-flex flex-wrap align-center ga-2 mt-3">
            <v-chip
              size="small"
              variant="tonal"
              :color="PROXY_STATE_COLOR[row.state]"
              class="font-weight-bold"
            >
              {{ t(`proxyLastStatus.status.${row.state}`) }}
            </v-chip>
            <v-chip
              v-if="row.isEvent"
              size="small"
              variant="tonal"
            >
              {{ t("proxyLastStatus.byEvent") }}
            </v-chip>
            <v-chip
              v-else-if="row.lag"
              size="small"
              variant="tonal"
              :color="row.state === 'LAG' ? 'error' : 'warning'"
              class="font-weight-bold"
            >
              {{ durationText(row.lag) }}
            </v-chip>
            <v-chip v-else-if="row.lag === 0" size="small" variant="tonal">
              {{ t("proxyLastStatus.noLag") }}
            </v-chip>
          </div>
        </div>
        <v-btn
          icon="mdi-close"
          variant="text"
          size="small"
          :aria-label="t('common.close')"
          @click="open = false"
        />
      </div>

      <div class="pa-4 pt-2 d-flex flex-column ga-5">
        <dl class="details">
          <template v-for="d in details" :key="d.label">
            <dt class="text-medium-emphasis">{{ d.label }}</dt>
            <dd :class="{ 'font-mono': d.mono }">{{ d.value }}</dd>
          </template>
        </dl>

        <section>
          <div class="text-subtitle-2 font-weight-bold mb-2">
            {{ t("proxyLastStatus.detail.reply") }}
          </div>
          <pre class="reply font-mono text-body-2 border rounded pa-3">{{
            reply
          }}</pre>
        </section>

        <section>
          <div class="d-flex align-center ga-2 mb-2">
            <div class="text-subtitle-2 font-weight-bold">
              {{ t("proxyLastStatus.detail.otherLines") }}
            </div>
            <v-spacer />
            <v-btn
              variant="outlined"
              size="small"
              :loading="loading"
              @click="loadLines"
            >
              {{ t("lastStatus.reload") }}
            </v-btn>
          </div>

          <v-alert
            v-if="error"
            type="error"
            variant="tonal"
            density="compact"
            class="mb-2"
            >{{ error }}</v-alert
          >

          <v-table density="compact" class="lines border rounded">
            <thead>
              <tr>
                <th>{{ t("proxyLastStatus.detail.destination") }}</th>
                <th>{{ t("proxyLastStatus.col.sentTime") }}</th>
                <th>{{ t("proxyLastStatus.col.lag") }}</th>
                <th>{{ t("col.status") }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-if="loading && !lines.length">
                <td colspan="4" class="text-center text-medium-emphasis">
                  <v-progress-circular indeterminate size="20" />
                </td>
              </tr>
              <tr v-else-if="!lines.length">
                <td colspan="4" class="text-center text-medium-emphasis">
                  {{ t("proxyLastStatus.detail.noLines") }}
                </td>
              </tr>
              <tr
                v-for="l in lines"
                :key="`${l.proxyCode}-${l.tmId}`"
                :class="{ current: l.current }"
              >
                <td class="text-no-wrap">
                  <div class="font-mono">{{ l.proxyCode }} #{{ l.tmId }}</div>
                  <div class="text-caption text-medium-emphasis">
                    {{
                      [
                        l.typeLocation,
                        l.current ? t("proxyLastStatus.detail.current") : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")
                    }}
                  </div>
                </td>
                <td class="font-mono text-no-wrap">
                  <div>{{ timeMs(l.sentTime) }}</div>
                  <div
                    v-if="l.sentAgo != null"
                    class="text-caption text-medium-emphasis"
                  >
                    {{ agoText(l.sentAgo) }}
                  </div>
                </td>
                <td>
                  <span
                    v-if="l.isEvent"
                    class="text-body-2 text-medium-emphasis text-no-wrap"
                  >
                    {{ t("proxyLastStatus.byEvent") }}
                  </span>
                  <v-chip
                    v-else-if="l.lag"
                    size="small"
                    variant="tonal"
                    :color="l.state === 'LAG' ? 'error' : 'warning'"
                    class="font-weight-bold"
                  >
                    {{ durationText(l.lag) }}
                  </v-chip>
                  <span
                    v-else-if="l.lag === 0"
                    class="text-body-2 text-success text-no-wrap"
                  >
                    {{ t("proxyLastStatus.noLag") }}
                  </span>
                  <span v-else class="text-medium-emphasis">—</span>
                </td>
                <td>
                  <v-chip
                    size="small"
                    variant="tonal"
                    :color="PROXY_STATE_COLOR[l.state]"
                    class="text-no-wrap"
                  >
                    {{ t(`proxyLastStatus.status.${l.state}`) }}
                  </v-chip>
                  <div
                    v-if="l.state === 'FAILED' && l.sentMsgReply"
                    class="text-caption font-mono pre-wrap mt-1"
                  >
                    {{ l.sentMsgReply }}
                  </div>
                </td>
              </tr>
            </tbody>
          </v-table>
        </section>

        <div class="d-flex flex-wrap ga-4 text-body-2">
          <router-link
            :to="{
              name: 'proxy-history',
              query: { mId: String(row.mId), tmId: String(row.tmId) },
            }"
            class="text-primary"
          >
            {{ t("proxyLastStatus.detail.toHistory") }} →
          </router-link>
          <router-link
            :to="{
              name: 'proxy-assign-destination',
              query: { serial: row.serialNo },
            }"
            class="text-primary"
          >
            {{ t("proxyLastStatus.detail.toAssign") }} →
          </router-link>
        </div>

        <p class="text-caption text-medium-emphasis mb-0">
          {{ t("proxyLastStatus.detail.footnote") }}
        </p>
      </div>
    </template>
  </v-navigation-drawer>
</template>

<style scoped>
.details {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 6px 24px;
  margin: 0;
}
.details dd {
  margin: 0;
  min-width: 0;
  word-break: break-all;
}
.reply {
  margin: 0;
  white-space: pre-wrap;
  word-break: break-all;
  background: rgba(var(--v-theme-on-surface), 0.03);
}
.pre-wrap {
  white-space: pre-wrap;
  word-break: break-all;
}
.lines td {
  vertical-align: top;
  padding-top: 8px !important;
  padding-bottom: 8px !important;
}
.lines .current td {
  background: rgba(var(--v-theme-primary), 0.05);
}
</style>
