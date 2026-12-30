<script setup lang="ts">
import MarketScreen from "./MarketScreen.vue";
import { useSession } from "./session.ts";
const session = useSession(new URLSearchParams(location.search).has("demo"));
</script>
<template><MarketScreen :session="session" /></template>
