<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useDisplay } from "vuetify";
import type { DeviceProxyHistoryResponse } from "@/api";
import { dateTimeMs, durationText } from "./lastStatus";
import {
  driverOf,
  PROXY_SEND_COLOR,
  PROXY_SLOW_SEC,
  sendDelay,
  sendState,
} from "./proxyHistory";

const props = defineProps<{ row?: DeviceProxyHistoryResponse }>();
const open = defineModel<boolean>({ default: false });

const { t } = useI18n();
const { smAndDown } = useDisplay();

/** "—" for null, undefined and blank strings */
const dash = (v: unknown) =>
  v == null || (typeof v === "string" && !v.trim()) ? "—" : String(v);
const time = (v: string | null | undefined) => (v ? dateTimeMs(v) : "—");

/** API status names for a state worked out on the page */
const STATUS_NAME = {
  sent: "SENT",
  slow: "SLOW",
  failed: "FAILED",
  notSent: "PENDING",
} as const;

const state = computed(() => (props.row ? sendState(props.row) : "notSent"));
const delay = computed(() => (props.row ? sendDelay(props.row) : null));

const title = computed(() => {
  const r = props.row;
  if (!r) return "";
  return `${r.proxyCode} #${r.tmId} · ${time(r.recordTime)}`;
});

const subtitle = computed(() => {
  const r = props.row;
  if (!r) return "";
  return [
    r.serialNo,
    r.plateNo,
    r.derivedId != null ? `derivedId ${r.derivedId}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
});

const details = computed(() => {
  const r = props.row;
  if (!r) return [];
  return [
    { label: "typeLocation", value: dash(r.typeLocation) },
    { label: t("proxyHistory.detail.driver"), value: dash(driverOf(r)) },
    { label: "recordTime", value: time(r.recordTime) },
    { label: "receiveTime", value: time(r.receiveTime) },
    { label: "sentTime", value: time(r.sentTime) },
    { label: "sentStatus", value: dash(r.sentStatus) },
    { label: "status", value: dash(r.status ?? STATUS_NAME[state.value]) },
    {
      label: "delaySec",
      value: delay.value == null ? "—" : String(Math.round(delay.value * 1000) / 1000),
    },
    { label: "tl_Id", value: dash(r.tl_Id) },
    { label: "CreatedAt", value: time(r.CreatedAt) },
  ];
});

/** Pretty-printed JSON; a string that is not JSON is shown as is */
function pretty(v: unknown) {
  if (v == null || v === "") return "—";
  let j = v;
  if (typeof j === "string") {
    try {
      j = JSON.parse(j);
    } catch {
      return j as string;
    }
  }
  return typeof j === "object" ? JSON.stringify(j, null, 2) : String(j);
}
const locationJson = computed(() => pretty(props.row?.locationJson));
const reply = computed(() => pretty(props.row?.sentMsgReply));
</script>

<template>
  <v-navigation-drawer
    v-model="open"
    location="right"
    temporary
    :width="smAndDown ? 360 : 720"
  >
    <template v-if="row">
      <div class="d-flex align-start ga-2 pa-6 pb-2">
        <div class="flex-grow-1 min-w-0">
          <div class="text-h6 font-weight-bold">{{ title }}</div>
          <div class="text-body-2 text-medium-emphasis">{{ subtitle }}</div>
          <div class="d-flex flex-wrap ga-2 mt-4">
            <v-chip
              size="small"
              variant="tonal"
              :color="PROXY_SEND_COLOR[state]"
              class="font-weight-bold"
            >
              {{ t(`proxyHistory.state.${state}`) }}
            </v-chip>
            <v-chip
              size="small"
              variant="tonal"
              :color="delay != null && delay > PROXY_SLOW_SEC ? 'warning' : 'grey'"
              class="font-weight-bold"
            >
              {{ t("proxyHistory.col.delay") }}
              {{ delay == null ? "—" : durationText(delay) }}
            </v-chip>
          </div>
        </div>
        <v-btn
          icon="mdi-close"
          variant="tonal"
          size="small"
          rounded="lg"
          :aria-label="t('common.close')"
          @click="open = false"
        />
      </div>

      <div class="pa-6 pt-2 d-flex flex-column ga-5">
        <dl class="details">
          <template v-for="d in details" :key="d.label">
            <dt class="text-medium-emphasis">{{ d.label }}</dt>
            <dd class="font-mono">{{ d.value }}</dd>
          </template>
        </dl>

        <section>
          <div class="text-body-2 font-weight-bold mb-2">
            {{ t("proxyHistory.detail.locationJson") }}
          </div>
          <pre class="box font-mono text-body-2">{{ locationJson }}</pre>
        </section>

        <section>
          <div class="text-body-2 font-weight-bold mb-2">
            {{ t("proxyHistory.detail.reply") }}
          </div>
          <pre class="box font-mono text-body-2">{{ reply }}</pre>
        </section>
      </div>
    </template>
  </v-navigation-drawer>
</template>

<style scoped>
.min-w-0 {
  min-width: 0;
}
.details {
  display: grid;
  grid-template-columns: 200px 1fr;
  gap: 10px 16px;
  margin: 0;
}
.details dd {
  margin: 0;
  min-width: 0;
  word-break: break-all;
}
.box {
  margin: 0;
  padding: 16px;
  border-radius: 8px;
  border: 1px solid rgb(var(--v-theme-input-border));
  background: rgb(var(--v-theme-surface-soft));
  white-space: pre-wrap;
  word-break: break-all;
}
</style>
