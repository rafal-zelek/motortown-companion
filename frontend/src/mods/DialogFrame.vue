<script setup lang="ts">
/**
 * A dialog is a fixed title, a scrolling body and fixed buttons, so the buttons
 * never leave the window. A body that overflows takes keyboard focus (to scroll
 * with arrows) and draws a hairline above the buttons.
 */
import { onBeforeUnmount, onMounted, onUpdated, ref } from "vue";
defineProps<{ title: string }>();
const body = ref<HTMLElement>();
const scrolls = ref(false);
function measure() {
  const el = body.value;
  if (el) scrolls.value = el.scrollHeight > el.clientHeight + 1;
}
const resized = new ResizeObserver(measure);
onMounted(() => {
  resized.observe(body.value!);
  measure();
});
onUpdated(measure);
onBeforeUnmount(() => resized.disconnect());
</script>
<template>
  <section
    class="dlg"
    :class="{ scrolls }"
    role="dialog"
    aria-modal="true"
    aria-labelledby="mt-dt"
  >
    <div class="dhead">
      <slot name="icon" />
      <h2 id="mt-dt" tabindex="-1" data-k="dt">{{ title }}</h2>
    </div>
    <div ref="body" class="dbody" :tabindex="scrolls ? 0 : undefined">
      <slot />
    </div>
    <div class="acts"><slot name="actions" /></div>
  </section>
</template>
