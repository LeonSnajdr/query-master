<script setup lang="ts">
/**
 * What is wrong with one field, right under it (the form's rule: a field's problem at the field,
 * the action's failure in a section message at the top). Its line is kept while there is no text,
 * so nothing moves when it comes or goes. Read out as it comes.
 */
defineProps<{
    text?: string;
}>();
</script>

<template>
    <p
        class="m-0 min-h-4 flex items-start gap-1 text-[12px] leading-4 text-error"
        data-testid="field-error-text"
    >
        <template v-if="text">
            <span class="i-lucide-circle-alert size-3.5 mt-px shrink-0" />
            <span
                class="min-w-0 [overflow-wrap:anywhere]"
                role="alert"
            >{{ text }}</span>
        </template>
    </p>
</template>
