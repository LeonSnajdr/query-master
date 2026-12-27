<script setup lang="ts">
import { ButtonContent, ButtonRoot, DialogClose, DialogContent, DialogRoot, DialogTitle } from "@vuetify/v0";
import { computed, shallowRef, useTemplateRef, watch } from "vue";
import { useI18n } from "vue-i18n";
import { errorMessage } from "@/api";
import type { SavedQuery } from "@/api";
import { namesAsChoices } from "@/choice";
import ChoiceField from "@/components/ChoiceField.vue";
import FieldError from "@/components/FieldError.vue";
import SectionMessage from "@/components/SectionMessage.vue";
import { useFormCheck } from "@/composables/formCheck";
import { useMessages } from "@/composables/messages";
import { useNotices } from "@/composables/notices";
import { draftOf, useQueriesStore } from "@/stores/queries";
import { stagesStatement, useTabsStore } from "@/stores/tabs";

/** Saves the query of a tab with a name and a folder, or changes or removes a saved one (stage 20). */
const props = defineProps<{
    tabId?: string;
}>();
const open = defineModel<boolean>({ default: false });

const { t } = useI18n();
const { say } = useMessages();
const notices = useNotices();
const tabs = useTabsStore();
const queries = useQueriesStore();

const tab = computed(() => tabs.tabs.find(item => item.id === props.tabId));
/** The saved query the tab shows, when it is one: then the dialog changes it. */
const existing = shallowRef<SavedQuery>();
const name = shallowRef("");
const folder = shallowRef("");
/** For the collection of the tab, or for its whole database. */
const scope = shallowRef<"collection" | "database">("collection");
const busy = shallowRef(false);
/** What went wrong saving or removing, beside the buttons; the dialog stays open. */
const error = shallowRef<string>();
const form = useTemplateRef("form");
const check = useFormCheck(form);
const nameMissing = computed(() => check.tried.value && !name.value.trim());

/** Only the document browser and the aggregation have a collection to save for. */
const hasCollection = computed(() => (tab.value?.kind === "browse" || tab.value?.kind === "aggregate") && tab.value.collection !== undefined);
const folderOptions = computed(() => namesAsChoices(tab.value ? queries.foldersOf(tab.value.connectionId) : []));
const scopeOptions = computed(() => [
    { value: "collection" as const, label: t("savedQuery.scope.collection", { name: tab.value?.collection ?? "" }) },
    { value: "database" as const, label: t("savedQuery.scope.database", { name: tab.value?.database ?? "" }) }
]);
/** The query as the shell writes it, to see what is saved. */
const statement = computed(() => {
    const current = tab.value;
    if (!current) return "";
    if (current.kind === "browse" || current.kind === "aggregate") return stagesStatement(current);
    return current.text;
});

watch(open, (isOpen) => {
    if (!isOpen || !tab.value) return;
    existing.value = queries.savedFor(tab.value);
    const start = existing.value ?? draftOf(tab.value);
    name.value = start?.name ?? "";
    folder.value = start?.folder ?? "";
    error.value = undefined;
    check.reset();
    scope.value = hasCollection.value && (start?.collection ?? null) !== null ? "collection" : "database";
});

async function save() {
    const current = tab.value;
    const draft = current ? draftOf(current) : undefined;
    if (!await check.attempt(name.value.trim() !== "") || !current || !draft) return;
    error.value = undefined;
    busy.value = true;
    try {
        await queries.save({
            ...draft,
            id: existing.value?.id ?? null,
            name: name.value.trim(),
            folder: folder.value.trim() || null,
            collection: hasCollection.value && scope.value === "collection" ? current.collection ?? null : null
        });
        notices.notify({ kind: "success", title: t("savedQuery.saved", { name: name.value.trim() }) });
        open.value = false;
    } catch (cause) {
        error.value = say(errorMessage(cause));
    } finally {
        busy.value = false;
    }
}

async function remove() {
    if (!existing.value) return;
    busy.value = true;
    try {
        await queries.remove(existing.value);
        notices.notify({ kind: "success", title: t("savedQuery.removed", { name: existing.value.name }) });
        open.value = false;
    } catch (cause) {
        error.value = say(errorMessage(cause));
    } finally {
        busy.value = false;
    }
}
</script>

<template>
    <DialogRoot v-model="open">
        <DialogContent class="dialog w-[min(94vw,34rem)]!">
            <form
                ref="form"
                @submit.prevent="save"
                class="flex flex-col gap-4"
                data-testid="save-query"
            >
                <DialogTitle class="dialog-title">
                    {{ $t(existing ? "savedQuery.editTitle" : "savedQuery.title") }}
                </DialogTitle>
                <SectionMessage
                    :text="error"
                    data-testid="save-query-error"
                />
                <div class="form-grid grid-cols-[6rem_1fr]! text-[13px]">
                    <span>{{ $t("savedQuery.name") }}:</span>
                    <input
                        v-model="name"
                        :aria-invalid="nameMissing || undefined"
                        :class="nameMissing ? 'field-invalid' : ''"
                        class="field"
                        data-testid="save-query-name"
                        type="text"
                    />
                    <FieldError
                        :text="nameMissing ? $t('savedQuery.error.name') : undefined"
                        class="col-start-2 -mt-1.5"
                    />
                    <span>{{ $t("savedQuery.folder") }}:</span>
                    <ChoiceField
                        v-model="folder"
                        :label="$t('savedQuery.folder')"
                        :options="folderOptions"
                        :placeholder="$t('savedQuery.folder.none')"
                        data-testid="save-query-folder"
                        free
                        markNew
                    />
                    <template v-if="hasCollection">
                        <span>{{ $t("savedQuery.scope") }}:</span>
                        <ChoiceField
                            v-model="scope"
                            :label="$t('savedQuery.scope')"
                            :options="scopeOptions"
                        />
                    </template>
                </div>
                <pre class="m-0 max-h-40 overflow-auto px-3 py-2 rounded-sm bg-on-surface/5 font-mono text-[12.5px] text-on-surface-strong whitespace-pre-wrap break-all">{{ statement }}</pre>
                <div class="flex gap-2">
                    <ButtonRoot
                        v-if="existing"
                        @click="remove"
                        :disabled="busy"
                        class="btn-danger"
                        data-testid="save-query-remove"
                    >
                        <ButtonContent>{{ $t("savedQuery.remove") }}</ButtonContent>
                    </ButtonRoot>
                    <span class="grow" />
                    <DialogClose class="btn-ghost">
                        {{ $t("action.cancel") }}
                    </DialogClose>
                    <ButtonRoot
                        @click="save"
                        :disabled="busy"
                        class="btn-primary"
                        data-testid="save-query-submit"
                    >
                        <ButtonContent>{{ $t("savedQuery.save") }}</ButtonContent>
                    </ButtonRoot>
                </div>
            </form>
        </DialogContent>
    </DialogRoot>
</template>
