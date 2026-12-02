<script setup lang="ts">
import { useResizeObserver } from "@vuetify/v0";
import { computed, shallowRef, useTemplateRef } from "vue";

/**
 * The address behind a connection's name in the tree. It takes only the room the name leaves and gives
 * way first: shortened with an ellipsis, then gone once only a stub of it would fit. The name is cut last.
 */
const props = defineProps<{
    address: string;
}>();

/** Below this width the address would show a few letters only: it leaves its room empty instead. */
const LEAST_WIDTH = 48;

const host = useTemplateRef("host");
const narrow = shallowRef(false);
const shown = computed(() => props.address.replace(/^mongodb(\+srv)?:\/\//, ""));

// Hidden by visibility, not removed: the span keeps its room and goes on being measured.
useResizeObserver(host, (entries) => {
    const width = entries[0]?.contentRect.width ?? host.value?.clientWidth ?? 0;
    narrow.value = width < LEAST_WIDTH;
});
</script>

<template>
    <span
        ref="host"
        :class="narrow ? 'invisible' : ''"
        :title="address"
        class="grow basis-0 min-w-0 truncate italic text-on-surface-variant"
        data-testid="connection-address"
    >{{ shown }}</span>
</template>
