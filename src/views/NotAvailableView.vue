<template>
  <!-- A menu from GET /menus that has no page in the console yet -->
  <v-empty-state icon="mdi-hammer-wrench" :title="$t('notAvailable.title')" :text="$t('notAvailable.text')">
    <template #media>
      <div class="text-medium-emphasis text-body-2 mb-2">{{ $route.path }}</div>
    </template>
    <template #actions>
      <v-btn color="primary" to="/dashboard">{{ $t('forbidden.back') }}</v-btn>
    </template>
  </v-empty-state>
</template>
