<script setup lang="ts">
import IconButton from "@/components/IconButton.vue";
import { useCopy } from "@/composables/clipboard";

/**
 * What a dialog says after its action, at its top under the title (as Atlassian's section message
 * and GitHub's banner): the whole text, in a box of its kind, an error with a button to copy it.
 * Nothing when there is no text. Problems of one field belong under that field, not here.
 */
withDefaults(defineProps<{
    text?: string;
    kind?: "error" | "warning" | "success" | "info";
}>(), { text: undefined, kind: "error" });

// A test id goes to the text itself.
defineOptions({ inheritAttrs: false });

const { copied, copy } = useCopy();

const LOOKS: Record<"error" | "warning" | "success" | "info", { box: string; icon: string }> = {
    error: { box: "border-error/40 bg-error/10", icon: "i-lucide-circle-x text-error" },
    warning: { box: "border-warning/40 bg-warning/10", icon: "i-lucide-triangle-alert text-warning" },
    success: { box: "border-success/40 bg-success/10", icon: "i-lucide-circle-check text-success" },
    info: { box: "border-primary/40 bg-primary/10", icon: "i-lucide-info text-primary" }
};
</script>

<template>
    <div
        v-if="text"
        :class="LOOKS[kind].box"
        :data-kind="kind"
        class="flex items-start gap-2.5 pl-3 pr-1.5 py-2 rounded-sm border text-[13px]"
        data-testid="section-message"
    >
        <span
            :class="LOOKS[kind].icon"
            class="size-4 mt-px shrink-0"
        />
        <!-- Read out as it comes. -->
        <span
            :role="kind === 'error' || kind === 'warning' ? 'alert' : 'status'"
            class="min-w-0 grow max-h-32 overflow-y-auto text-on-surface-strong whitespace-pre-wrap break-words select-text"
            v-bind="$attrs"
        >{{ text }}</span>
        <IconButton
            v-if="kind === 'error'"
            @click="copy(text)"
            :icon="copied ? 'i-lucide-check' : 'i-lucide-copy'"
            :label="$t(copied ? 'action.copied' : 'action.copy')"
            :tint="copied ? 'text-success' : undefined"
            class="-my-0.5"
        />
    </div>
</template>
