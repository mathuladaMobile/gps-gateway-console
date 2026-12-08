<script setup lang="ts">
import { useI18n } from "vue-i18n";
import { useMenuStore, type NavGroup, type NavItem } from "@/stores/menu";

// Read-only: the menus and permission codes GET /menus returned for the signed-in user
const menus = useMenuStore();
const { t, te } = useI18n();
const groupTitle = (g: NavGroup) => (te(`group.${g.code}`) ? t(`group.${g.code}`) : g.code);
const itemTitle = (i: NavItem) => (te(`menu.${i.name}`) ? t(`menu.${i.name}`) : i.title);
</script>

<template>
  <v-card>
    <v-table density="compact" fixed-header height="calc(100vh - 200px)">
      <thead>
        <tr>
          <th>{{ $t("roles.menu") }}</th>
          <th>Permissions</th>
        </tr>
      </thead>
      <tbody>
        <template v-for="group in menus.groups" :key="group.code">
          <tr class="bg-surface-variant">
            <td colspan="2" class="font-weight-bold">
              <v-icon :icon="group.icon" size="small" class="mr-2" />{{ groupTitle(group) }}
            </td>
          </tr>
          <tr v-for="item in group.items" :key="item.path">
            <td class="pl-10">{{ itemTitle(item) }}</td>
            <td>
              <v-chip size="x-small" color="success" class="ma-1">view</v-chip>
              <v-chip
                v-for="code in menus.permissionsOf(item.path)"
                :key="code"
                size="x-small"
                color="primary"
                class="ma-1"
              >
                {{ code }}
              </v-chip>
            </td>
          </tr>
        </template>
      </tbody>
    </v-table>
  </v-card>
</template>
