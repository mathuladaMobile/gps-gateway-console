<script setup lang="ts">
import dayjs from "dayjs";
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { useI18n } from "vue-i18n";
import { deviceApi, type DeviceTransMonitorResponse } from "@/api";
import { useLoader } from "@/composables/useLoader";
import { usePageActive } from "@/composables/usePageActive";
import { agoText, dateTimeMs, durationLong } from "./lastStatus";
import {
  LINE_COLOR,
  lineState,
  ONLINE_SEC,
  parseDrive,
  parseSerials,
  SWIPE_IN,
  SWIPE_OUT,
} from "./transmission";

const MAX_SERIALS = 10;
const AUTO_OPTIONS = [0, 30, 60, 300];

const { t } = useI18n();
const { loading, error, run } = useLoader();
const route = useRoute();

// ---- Serial input: free text → chips (max 10, trimmed, duplicates dropped)
const input = ref("");
const serials = computed(() => parseSerials(input.value));
const over = computed(() => serials.value.length > MAX_SERIALS);
const canSearch = computed(
  () => serials.value.length > 0 && !over.value && !loading.value,
);
function removeSerial(s: string) {
  input.value = serials.value.filter((x) => x !== s).join("\n");
}

// ---- Check: the serials are frozen on search; auto refresh and "check again" reuse them
const checked = ref<string[]>([]);
const results = ref<DeviceTransMonitorResponse[]>([]);
const checkedAt = ref("");

async function check(list = serials.value) {
  if (!list.length) {
    error.value = t("monitoring.selectDevices");
    return;
  }
  if (loading.value) return;
  const res = await run(() => deviceApi.transmission(list));
  // An error keeps the previous results
  if (!res) return;
  checked.value = list;
  results.value = res.devices ?? [];
  checkedAt.value = dayjs().format("HH:mm:ss");
  countdown.value = autoSec.value;
}
const recheck = () => checked.value.length && check(checked.value);

// ---- Auto refresh: default 1 min · only while the page is in use (current tab,
// browser tab visible, user not idle) and no request is running; coming back after a pause refreshes at once
const autoSec = ref(60);
const countdown = ref(60);
const { active } = usePageActive(() => (countdown.value = 1));
const now = ref(Date.now());
let timer: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  timer = setInterval(() => {
    if (document.hidden) return;
    now.value = Date.now();
    if (!active.value) return;
    if (!autoSec.value || loading.value || !checked.value.length) return;
    if (--countdown.value <= 0) recheck();
  }, 1000);
});
onUnmounted(() => clearInterval(timer));
watch(autoSec, (v) => (countdown.value = v));

const autoLabel = (sec: number) =>
  !sec
    ? t("transmission.auto.off")
    : sec >= 60
      ? t("lastStatus.unit.min", { n: sec / 60 })
      : t("lastStatus.unit.sec", { n: sec });
const autoItems = AUTO_OPTIONS.map((v) => ({ value: v, title: autoLabel(v) }));

// ---- Cards
/** Seconds from `v` to now; null when empty / invalid */
const since = (v: string | null | undefined) => {
  if (!v) return null;
  const d = dayjs(v);
  return d.isValid() ? Math.max(0, (now.value - d.valueOf()) / 1000) : null;
};
const ago = (v: string | null | undefined) => {
  const s = since(v);
  return s == null ? "" : agoText(s);
};

function driveText(txt: string | null) {
  const x = parseDrive(txt);
  if (!x) return "—";
  if (!x.name && !x.id && !x.lic) return x.raw;
  return [
    x.name,
    x.id && t("transmission.drive.card", { v: x.id }),
    x.exp && t("transmission.drive.exp", { v: x.exp }),
    x.lic && t("transmission.drive.lic", { v: x.lic }),
  ]
    .filter(Boolean)
    .join(" · ");
}
function swipeText(type: number | null, time: string | null) {
  const at = time ? dateTimeMs(time) : "—";
  if (type === SWIPE_IN) return `${t("transmission.swipe.in")} · ${at}`;
  if (type === SWIPE_OUT) return `${t("transmission.swipe.out")} · ${at}`;
  return time
    ? t("transmission.swipe.clearedAt", { at })
    : t("transmission.swipe.none");
}

const cards = computed(() =>
  results.value.slice(0, MAX_SERIALS).map((d) => {
    if (!d.found) return { d, found: false as const };
    const age = since(d.recordTime);
    const online = age != null && age <= ONLINE_SEC;
    const lines = (d.proxy ?? []).map((p) => ({ p, ...lineState(p) }));
    const ok = lines.filter((l) => l.status === "SENT").length;
    const bad = lines.filter((l) => l.status === "LAG" || l.status === "FAIL").length;
    const warn = lines.filter((l) => l.status === "WAIT").length;
    const sum = [
      {
        label: online
          ? "Online"
          : `Offline · ${age == null ? "—" : durationLong(age)}`,
        color: online ? "success" : "error",
      },
    ];
    if (lines.length)
      sum.push({
        label: t("transmission.allSent", { n: ok, total: lines.length }),
        color: ok === lines.length ? "success" : "grey",
      });
    if (bad + warn)
      sum.push({
        label: t("transmission.problems", { n: bad + warn }),
        color: bad ? "error" : "warning",
      });
    const info = [
      {
        k: t("transmission.info.recordTime"),
        v: d.recordTime
          ? `${dateTimeMs(d.recordTime)}${age != null ? ` · ${agoText(age)}` : ""}`
          : "—",
      },
      {
        k: t("transmission.info.engineOff"),
        v: d.engineOffTime
          ? dateTimeMs(d.engineOffTime)
          : t("transmission.info.engineOn"),
      },
      { k: t("transmission.info.swipe"), v: swipeText(d.swipeType, d.swipeTime) },
      { k: t("transmission.info.driver"), v: driveText(d.driveInfo) },
    ];
    const sub = [
      [d.plateNo, d.provinceName].filter(Boolean).join(" "),
      d.GPSModelName,
    ]
      .filter(Boolean)
      .join(" · ");
    return { d, found: true as const, sum, info, lines, sub };
  }),
);
const foundCount = computed(() => cards.value.filter((c) => c.found).length);

// ?serial=... (e.g. from Device Last Status) fills that device and checks it.
// Watched, not read once, because the page is kept alive between visits.
watch(
  () => route.query.serial,
  (serial) => {
    if (typeof serial !== "string" || !serial) return;
    input.value = serial;
    check([serial]);
  },
  { immediate: true },
);
</script>

<template>
  <div class="d-flex flex-column ga-4">
    <div class="d-flex flex-wrap align-end justify-space-between ga-3">
      <p class="text-medium-emphasis mb-0">{{ t("transmission.subtitle") }}</p>
      <div class="d-flex flex-wrap align-center ga-2 text-body-2 text-medium-emphasis">
        <span>
          {{ t("transmission.updated", { at: checkedAt || "—" }) }} ·
          {{
            autoSec
              ? t("transmission.auto.every", { t: autoLabel(autoSec) })
              : t("transmission.auto.disabled")
          }}
        </span>
        <v-select
          v-model="autoSec"
          :items="autoItems"
          density="compact"
          hide-details
          class="auto-select"
          :aria-label="t('transmission.auto.label')"
        />
        <v-btn
          variant="outlined"
          height="40"
          :disabled="!checked.length"
          :loading="loading && !!checked.length"
          @click="recheck"
        >
          {{ t("transmission.refresh") }}
        </v-btn>
      </div>
    </div>

    <v-card>
      <v-card-text class="d-flex flex-column ga-3">
        <div>
          <div class="text-body-2 text-medium-emphasis mb-1">
            {{ t("transmission.inputLabel", { max: MAX_SERIALS }) }}
          </div>
          <v-textarea
            v-model="input"
            rows="3"
            auto-grow
            variant="outlined"
            :placeholder="t('transmission.placeholder')"
            class="font-mono"
            :error="over"
            hide-details
          />
        </div>
        <div class="d-flex flex-wrap align-center ga-2">
          <v-chip
            v-for="(s, i) in serials"
            :key="s"
            size="small"
            variant="tonal"
            :color="i >= MAX_SERIALS ? 'error' : 'primary'"
            class="font-mono"
            closable
            :close-label="t('transmission.remove')"
            @click:close="removeSerial(s)"
          >
            {{ s }}
          </v-chip>
          <span
            class="text-body-2"
            :class="over ? 'text-error font-weight-bold' : 'text-medium-emphasis'"
          >
            {{ serials.length }} / {{ MAX_SERIALS
            }}<template v-if="over"> · {{ t("transmission.over") }}</template>
          </span>
        </div>
        <div class="d-flex flex-wrap align-center ga-3">
          <v-btn
            color="primary"
            height="44"
            :disabled="!canSearch"
            :loading="loading && !checked.length"
            @click="check()"
          >
            {{ t("transmission.check") }}
          </v-btn>
          <v-btn variant="outlined" height="44" @click="input = ''">
            {{ t("transmission.clear") }}
          </v-btn>
          <span class="text-caption text-medium-emphasis flex-1-1">
            {{ t("transmission.hint") }}
          </span>
        </div>
      </v-card-text>
    </v-card>

    <v-alert v-if="error" type="error" variant="tonal" density="compact">{{
      error
    }}</v-alert>

    <template v-if="checked.length">
      <div class="d-flex flex-wrap align-center justify-space-between ga-2">
        <div class="text-body-2">
          {{ t("transmission.result") }}
          <strong>{{ cards.length }}</strong> {{ t("transmission.boxes") }}
          <span class="text-medium-emphasis">
            ·
            {{
              t("transmission.foundSummary", {
                found: foundCount,
                notFound: cards.length - foundCount,
                at: checkedAt,
              })
            }}
          </span>
        </div>
        <v-btn variant="outlined" size="small" :loading="loading" @click="recheck">
          {{ t("transmission.recheck") }}
        </v-btn>
      </div>

      <v-card v-for="c in cards" :key="c.d.serialNo" class="device">
        <div class="head" :class="{ 'head--missing': !c.found }">
          <div>
            <div class="d-flex flex-wrap align-center ga-2">
              <span class="font-mono text-subtitle-1 font-weight-bold">{{
                c.d.serialNo
              }}</span>
              <v-chip
                size="small"
                variant="tonal"
                :color="c.found ? 'primary' : 'grey'"
                class="font-weight-bold"
                :class="{ 'font-mono': c.found }"
              >
                {{ c.found ? `mId ${c.d.mId}` : t("transmission.notFound") }}
              </v-chip>
            </div>
            <div class="text-body-2 text-medium-emphasis mt-1">
              {{ c.found ? c.sub : "found = false" }}
            </div>
          </div>
          <div v-if="c.found" class="d-flex flex-wrap ga-2">
            <v-chip
              v-for="x in c.sum"
              :key="x.label"
              size="small"
              variant="tonal"
              :color="x.color"
              class="font-weight-bold"
            >
              {{ x.label }}
            </v-chip>
          </div>
        </div>

        <template v-if="c.found">
          <dl class="info">
            <div v-for="x in c.info" :key="x.k">
              <dt class="text-caption text-medium-emphasis">{{ x.k }}</dt>
              <dd>{{ x.v }}</dd>
            </div>
          </dl>

          <v-table density="comfortable" class="lines">
            <thead>
              <tr>
                <th>{{ t("transmission.col.destination") }}</th>
                <th>{{ t("transmission.col.recordTime") }}</th>
                <th>{{ t("transmission.col.sentTime") }}</th>
                <th>{{ t("transmission.col.lag") }}</th>
                <th>{{ t("transmission.col.status") }}</th>
                <th>{{ t("transmission.col.reply") }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="l in c.lines" :key="l.p.tmId">
                <td class="text-no-wrap">
                  <span class="font-mono text-body-2"
                    >{{ l.p.proxyCode }} #{{ l.p.tmId }}</span
                  >
                  <div class="text-caption text-medium-emphasis">
                    {{ [l.p.proxyName, l.type].filter(Boolean).join(" · ") }}
                  </div>
                </td>
                <td class="font-mono text-body-2 text-no-wrap">
                  {{ l.p.recordTime ? dateTimeMs(l.p.recordTime) : "—" }}
                </td>
                <td class="font-mono text-body-2 text-no-wrap">
                  {{ l.p.sentTime ? dateTimeMs(l.p.sentTime) : "—" }}
                  <div class="text-caption text-medium-emphasis">
                    {{ ago(l.p.sentTime) }}
                  </div>
                </td>
                <td class="text-no-wrap">
                  <span
                    v-if="!l.isLocation"
                    class="text-body-2 text-medium-emphasis"
                    >{{ t("transmission.lag.event") }}</span
                  >
                  <span
                    v-else-if="l.lag == null"
                    class="text-body-2 text-medium-emphasis"
                    >—</span
                  >
                  <span v-else-if="!l.lag" class="text-body-2 text-success">{{
                    t("transmission.lag.none")
                  }}</span>
                  <v-chip
                    v-else
                    size="small"
                    variant="tonal"
                    :color="l.status === 'LAG' ? 'error' : 'warning'"
                    class="font-weight-bold"
                  >
                    {{ durationLong(l.lag) }}
                  </v-chip>
                </td>
                <td class="text-no-wrap">
                  <v-chip
                    size="small"
                    variant="tonal"
                    :color="LINE_COLOR[l.status]"
                    class="font-weight-bold"
                  >
                    {{ t(`transmission.status.${l.status}`) }}
                  </v-chip>
                </td>
                <td class="reply font-mono text-caption">
                  {{ l.p.sentMsgReply || "—" }}
                </td>
              </tr>
            </tbody>
          </v-table>
          <div
            v-if="!c.lines.length"
            class="pa-4 text-body-2 text-medium-emphasis"
          >
            {{ t("transmission.noProxy") }} ·
            <router-link to="/proxy/assign-destination" class="text-primary">{{
              t("transmission.toAssign")
            }}</router-link>
          </div>
        </template>
        <div v-else class="pa-4 text-body-2 text-medium-emphasis">
          {{ t("transmission.notFoundHint") }}
          <router-link to="/device/master" class="text-primary">Master →</router-link>
        </div>
      </v-card>
    </template>

    <p class="text-caption text-medium-emphasis mb-0">
      {{ t("transmission.footnote") }}
    </p>
  </div>
</template>

<style scoped>
.auto-select {
  width: 130px;
  flex: none;
}
.device {
  overflow: hidden;
}
.head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
  padding: 14px 16px;
  border-bottom: 1px solid rgb(var(--v-theme-input-border));
}
.head--missing {
  background: rgb(var(--v-theme-surface-soft));
}
.info {
  margin: 0;
  padding: 12px 16px;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 8px 16px;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
.info dd {
  margin: 0;
  word-break: break-all;
}
.lines :deep(th) {
  font-size: 12px !important;
  font-weight: 600 !important;
  white-space: nowrap;
  background: rgb(var(--v-theme-surface-soft));
}
.lines :deep(td) {
  vertical-align: top;
  padding-top: 10px !important;
  padding-bottom: 10px !important;
}
.reply {
  max-width: 260px;
  word-break: break-all;
}
</style>
