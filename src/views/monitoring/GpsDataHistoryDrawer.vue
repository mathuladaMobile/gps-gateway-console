<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useDisplay } from "vuetify";
import { dateTimeMs } from "./lastStatus";
import { num, str, type GpsItem } from "./gpsHistory";

const props = defineProps<{ row?: GpsItem }>();
const open = defineModel<boolean>({ default: false });

const { t } = useI18n();
const { smAndDown } = useDisplay();

const title = computed(() => {
  const r = props.row;
  if (!r) return "";
  const no = str(r.record_no);
  return [dateTimeMs(str(r.recordTime)), no && `#${no}`]
    .filter(Boolean)
    .join(" · ");
});
const subtitle = computed(() =>
  [str(props.row?.serialNumber), str(props.row?.equipmentType)]
    .filter(Boolean)
    .join(" · "),
);
const json = computed(() => JSON.stringify(props.row ?? {}, null, 2));

const lat = computed(() => num(props.row?.lat));
const lon = computed(() => num(props.row?.lon));
const mapsUrl = computed(
  () => `https://www.google.com/maps?q=${lat.value},${lon.value}`,
);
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

      <div class="pa-6 pt-4 d-flex flex-column ga-5">
        <section>
          <div class="text-body-2 font-weight-bold mb-2">
            {{ t("gpsHistory.raw") }}
          </div>
          <pre class="box font-mono text-body-2">{{ json }}</pre>
        </section>

        <a
          v-if="lat != null && lon != null"
          :href="mapsUrl"
          target="_blank"
          rel="noopener"
          class="text-primary text-body-2"
        >
          {{ t("dltHistory.detail.openMap") }} ↗
        </a>
      </div>
    </template>
  </v-navigation-drawer>
</template>

<style scoped>
.min-w-0 {
  min-width: 0;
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
