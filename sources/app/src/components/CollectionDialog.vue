<script setup lang="ts">
import { ButtonContent, ButtonRoot, DialogClose, DialogContent, DialogRoot, DialogTitle, SwitchRoot, SwitchThumb, SwitchTrack, TabsItem, TabsList, TabsPanel, TabsRoot } from "@vuetify/v0";
import { computed, nextTick, ref, shallowRef, useTemplateRef, watch } from "vue";
import { useI18n } from "vue-i18n";
import { backend, errorMessage } from "@/api";
import ChoiceField from "@/components/ChoiceField.vue";
import CodeEditor from "@/components/CodeEditor.vue";
import CollationFields from "@/components/CollationFields.vue";
import FieldError from "@/components/FieldError.vue";
import SectionMessage from "@/components/SectionMessage.vue";
import { useFormCheck } from "@/composables/formCheck";
import { useMessages } from "@/composables/messages";
import type { CollectionRequest } from "@/composables/dialogs";
import { isDoc, toShell } from "@/shell/ejson";
import type { Doc, Json } from "@/shell/ejson";
import { parseValue } from "@/shell/parse";
import { collationDoc, emptyCollation } from "@/shell/collation";
import type { CollationForm } from "@/shell/collation";
import { replyError } from "@/shell/plan";
import { useConnectionsStore } from "@/stores/connections";

/**
 * Creates a collection or a view, or changes the validator of a collection, with
 * time series (MongoDB 5.0 and later).
 */
const props = defineProps<{
    request?: CollectionRequest;
}>();
const open = defineModel<boolean>({ default: false });

const LEVELS = ["off", "strict", "moderate"] as const;
const ACTIONS = ["error", "warn"] as const;
const GRANULARITIES = ["seconds", "minutes", "hours"] as const;

const { t } = useI18n();
const { say } = useMessages();
const connections = useConnectionsStore();

const tab = shallowRef("options");
const name = shallowRef("");
const capped = shallowRef(false);
const size = shallowRef("");
const max = shallowRef("");
const timeSeries = shallowRef(false);
const timeField = shallowRef("");
const metaField = shallowRef("");
const granularity = shallowRef<typeof GRANULARITIES[number]>("seconds");
const level = shallowRef<typeof LEVELS[number]>("off");
const action = shallowRef<typeof ACTIONS[number]>("error");
const validator = shallowRef("{}");
const collation = ref<CollationForm>(emptyCollation());
const viewOn = shallowRef("");
const pipeline = shallowRef("[\n    \n]");
const busy = shallowRef(false);
const error = shallowRef<string>();

const mode = computed(() => props.request?.mode ?? "collection");
/** Level and action apply to a validator; on a new collection without one they would be dropped. */
const levelsApply = computed(() => mode.value === "validator" || validator.value.replace(/\s/g, "") !== "{}");
const tabs = computed(() => (mode.value === "view" ? ["view", "collation"] : mode.value === "validator" ? ["validator"] : ["options", "validator", "collation"]));
const collections = computed(() => (props.request ? connections.collectionsOf(props.request.connectionId, props.request.database) : []));
const option = <T extends string>(values: readonly T[], prefix: string) => values.map(value => ({ value, label: t(`${prefix}.${value}`) }));
const sourceOptions = computed(() => collections.value.map(value => ({ value, label: value })));
const title = computed(() => t(`collectionDialog.title.${mode.value}`));

/** What is wrong with a text that should be a document (or an array); `undefined` when it is one. */
function shapeProblem(text: string, wanted: "document" | "array"): string | undefined {
    let value: Json;
    try {
        value = parseValue(text);
    } catch (cause) {
        return say(errorMessage(cause));
    }
    if (wanted === "array") return Array.isArray(value) ? undefined : t("collectionDialog.error.pipeline");
    return isDoc(value) ? undefined : t("document.error.notDocument");
}

const formElement = useTemplateRef("formElement");
const check = useFormCheck(formElement);
/** The problems of the fields, each said under its field once save was pressed; in the order of the tabs. */
const problems = computed(() => {
    const found: { field: "name" | "size" | "timeField" | "validator" | "pipeline"; tab: string; text: string }[] = [];
    if (mode.value !== "validator" && !name.value.trim()) found.push({ field: "name", tab: tabs.value[0]!, text: t("collectionDialog.error.name") });
    if (mode.value === "collection" && capped.value && number(size.value) === undefined) found.push({ field: "size", tab: "options", text: t("collectionDialog.error.size") });
    if (mode.value === "collection" && timeSeries.value && !timeField.value.trim()) found.push({ field: "timeField", tab: "options", text: t("collectionDialog.error.timeField") });
    if (mode.value !== "view") {
        const text = shapeProblem(validator.value, "document");
        if (text) found.push({ field: "validator", tab: "validator", text });
    }
    if (mode.value === "view") {
        const text = shapeProblem(pipeline.value, "array");
        if (text) found.push({ field: "pipeline", tab: "view", text });
    }
    return found;
});
function problemOf(field: string): string | undefined {
    return check.tried.value ? problems.value.find(problem => problem.field === field)?.text : undefined;
}

/** The current validator of the collection, to edit it. */
async function loadValidator(request: CollectionRequest) {
    const page = await backend.runCursorCommand(request.connectionId, request.database, { listCollections: 1, filter: { name: request.collection ?? "" } }, 1);
    const options = page.documents[0]?.options;
    if (!isDoc(options)) return;
    if (isDoc(options.validator)) validator.value = toShell(options.validator);
    level.value = LEVELS.find(value => value === options.validationLevel) ?? "strict";
    action.value = ACTIONS.find(value => value === options.validationAction) ?? "error";
}

// Also a new request while the dialog counts as open (closed with Escape, opened again) starts afresh.
watch([open, () => props.request], async ([isOpen]) => {
    if (!isOpen || !props.request) return;
    error.value = undefined;
    check.reset();
    await nextTick();
    tab.value = tabs.value[0]!;
    name.value = props.request.collection ?? "";
    capped.value = false;
    size.value = "";
    max.value = "";
    timeSeries.value = false;
    timeField.value = "";
    metaField.value = "";
    level.value = mode.value === "validator" ? "strict" : "off";
    action.value = "error";
    validator.value = "{}";
    collation.value = emptyCollation();
    viewOn.value = props.request.collection ?? collections.value[0] ?? "";
    pipeline.value = props.request.pipeline ?? "[\n    \n]";
    if (mode.value === "validator") await loadValidator(props.request).catch(cause => (error.value = say(errorMessage(cause))));
    // A proposal (the schema analysis) replaces the current validator; level and action stay as read.
    if (props.request?.validator) validator.value = props.request.validator;
});

function number(text: string): number | undefined {
    const value = Number(text);
    return text.trim() !== "" && Number.isInteger(value) && value > 0 ? value : undefined;
}

/** The command the dialog stands for; the form has no problems (see `problems`). */
function command(): Doc {
    const validatorValue = parseValue(validator.value);
    if (!isDoc(validatorValue)) throw new Error(t("document.error.notDocument"));
    const validation: Doc = Object.keys(validatorValue).length > 0 || mode.value === "validator"
        ? { validator: validatorValue, validationLevel: level.value, validationAction: action.value }
        : {};
    const chosen = collationDoc(collation.value);
    const collationPart: Doc = chosen ? { collation: chosen } : {};
    if (mode.value === "validator") return { collMod: name.value, ...validation };
    if (mode.value === "view") {
        const stages = parseValue(pipeline.value);
        if (!Array.isArray(stages)) throw new Error(t("collectionDialog.error.pipeline"));
        return { create: name.value.trim(), viewOn: viewOn.value, pipeline: stages, ...collationPart };
    }
    const result: Doc = { create: name.value.trim() };
    if (capped.value) {
        const bytes = number(size.value);
        if (bytes === undefined) throw new Error(t("collectionDialog.error.size"));
        Object.assign(result, { capped: true, size: bytes }, number(max.value) === undefined ? {} : { max: number(max.value)! });
    }
    if (timeSeries.value) {
        if (!timeField.value.trim()) throw new Error(t("collectionDialog.error.timeField"));
        result.timeseries = { timeField: timeField.value.trim(), ...(metaField.value.trim() ? { metaField: metaField.value.trim() } : {}), granularity: granularity.value };
    }
    return { ...result, ...validation, ...collationPart };
}

async function save() {
    const request = props.request;
    if (!request) return;
    const first = problems.value[0];
    if (first) tab.value = first.tab as typeof tab.value;
    if (!await check.attempt(first === undefined)) return;
    error.value = undefined;
    busy.value = true;
    try {
        const reply = await backend.runCommand(request.connectionId, request.database, command());
        const failure = replyError(reply);
        if (failure) throw new Error(say(failure));
        open.value = false;
        await connections.loadDatabases(request.connectionId);
    } catch (cause) {
        error.value = say(errorMessage(cause));
    } finally {
        busy.value = false;
    }
}
</script>

<template>
    <DialogRoot v-model="open">
        <DialogContent class="dialog w-[min(94vw,32rem)]!">
            <form
                ref="formElement"
                @submit.prevent="save"
                class="flex flex-col gap-4"
            >
                <DialogTitle class="dialog-title text-[21px]!">
                    {{ title }}
                </DialogTitle>
                <SectionMessage
                    :text="error"
                    data-testid="collection-error"
                />

                <div class="grid grid-cols-[3.5rem_1fr] items-center gap-x-3 gap-y-1">
                    <label
                        class="text-[13px]"
                        for="collection-name"
                    >{{ $t("connection.field.name") }}:</label>
                    <input
                        id="collection-name"
                        v-model="name"
                        :aria-invalid="problemOf('name') !== undefined || undefined"
                        :class="problemOf('name') ? 'field-invalid' : ''"
                        :disabled="mode === 'validator'"
                        class="field grow disabled:opacity-60"
                        data-testid="collection-name"
                        spellcheck="false"
                    />
                    <FieldError
                        :text="problemOf('name')"
                        class="col-start-2"
                    />
                </div>

                <!-- Built anew per kind of dialog: the tabs differ, and a tab only selects once it is there. -->
                <TabsRoot
                    :key="mode"
                    v-model="tab"
                    mandatory
                >
                    <TabsList
                        :label="title"
                        class="flex border-b border-divider"
                    >
                        <TabsItem
                            v-for="item in tabs"
                            :key="item"
                            :data-testid="`collection-tab-${item}`"
                            :value="item"
                            class="h-8 px-3 text-[13px] text-on-surface border-b-2 border-transparent hover:text-on-surface-strong data-[selected]:text-primary data-[selected]:border-primary"
                        >
                            {{ $t(`collectionDialog.tab.${item}`) }}
                        </TabsItem>
                    </TabsList>

                    <div class="min-h-72 pt-4 text-[13px]">
                        <TabsPanel
                            class="form-grid grid-cols-[12rem_1fr]!"
                            value="options"
                        >
                            <span>{{ $t("collectionDialog.capped") }}:</span>
                            <!-- A time series cannot be capped (the server refuses both): each greys the other. -->
                            <SwitchRoot
                                v-model="capped"
                                :class="timeSeries ? 'opacity-40' : ''"
                                :disabled="timeSeries"
                                :label="$t('collectionDialog.capped')"
                            >
                                <SwitchTrack class="switch-track">
                                    <SwitchThumb class="switch-thumb" />
                                </SwitchTrack>
                            </SwitchRoot>
                            <span>{{ $t("collectionDialog.size") }}:</span>
                            <input
                                v-model="size"
                                :aria-invalid="problemOf('size') !== undefined || undefined"
                                :class="problemOf('size') ? 'field-invalid' : ''"
                                :disabled="!capped"
                                :placeholder="$t('collectionDialog.size.placeholder')"
                                class="field w-36 disabled:opacity-50"
                                inputmode="numeric"
                            />
                            <FieldError
                                :text="problemOf('size')"
                                class="col-start-2 -mt-1.5"
                            />
                            <span>{{ $t("collectionDialog.max") }}:</span>
                            <input
                                v-model="max"
                                :disabled="!capped"
                                :placeholder="$t('collectionDialog.max.placeholder')"
                                class="field w-36 disabled:opacity-50"
                                inputmode="numeric"
                            />
                            <span class="pt-3 border-t border-divider">{{ $t("collectionDialog.timeSeries") }}:</span>
                            <span class="pt-3 border-t border-divider">
                                <SwitchRoot
                                    v-model="timeSeries"
                                    :class="capped ? 'opacity-40' : ''"
                                    :disabled="capped"
                                    :label="$t('collectionDialog.timeSeries')"
                                >
                                    <SwitchTrack class="switch-track">
                                        <SwitchThumb class="switch-thumb" />
                                    </SwitchTrack>
                                </SwitchRoot>
                            </span>
                            <template v-if="timeSeries">
                                <span>{{ $t("collectionDialog.timeField") }}:</span>
                                <input
                                    v-model="timeField"
                                    :aria-invalid="problemOf('timeField') !== undefined || undefined"
                                    :class="problemOf('timeField') ? 'field-invalid' : ''"
                                    class="field"
                                    spellcheck="false"
                                />
                                <FieldError
                                    :text="problemOf('timeField')"
                                    class="col-start-2 -mt-1.5"
                                />
                                <span>{{ $t("collectionDialog.metaField") }}:</span>
                                <input
                                    v-model="metaField"
                                    class="field"
                                    spellcheck="false"
                                />
                                <span>{{ $t("collectionDialog.granularity") }}:</span>
                                <ChoiceField
                                    v-model="granularity"
                                    :label="$t('collectionDialog.granularity')"
                                    :options="option(GRANULARITIES, 'collectionDialog.granularity')"
                                />
                            </template>
                        </TabsPanel>

                        <TabsPanel
                            class="flex flex-col gap-2"
                            value="validator"
                        >
                            <div class="form-grid">
                                <span>{{ $t("collectionDialog.level") }}:</span>
                                <ChoiceField
                                    v-model="level"
                                    :disabled="!levelsApply"
                                    :label="$t('collectionDialog.level')"
                                    :options="option(LEVELS, 'collectionDialog.level')"
                                />
                                <span>{{ $t("collectionDialog.action") }}:</span>
                                <ChoiceField
                                    v-model="action"
                                    :disabled="!levelsApply"
                                    :label="$t('collectionDialog.action')"
                                    :options="option(ACTIONS, 'collectionDialog.action')"
                                />
                            </div>
                            <span class="mt-2 pt-3 border-t border-divider">{{ $t("collectionDialog.validator") }}</span>
                            <div
                                :aria-invalid="problemOf('validator') ? true : undefined"
                                :class="problemOf('validator') ? 'border-error' : 'border-divider'"
                                class="h-44 rounded-sm bg-background border"
                            >
                                <CodeEditor
                                    v-model="validator"
                                    :label="$t('collectionDialog.validator')"
                                />
                            </div>
                            <FieldError :text="problemOf('validator')" />
                        </TabsPanel>

                        <TabsPanel
                            class="flex flex-col gap-2"
                            value="view"
                        >
                            <div class="form-grid">
                                <span>{{ $t("collectionDialog.viewOn") }}:</span>
                                <ChoiceField
                                    v-model="viewOn"
                                    :label="$t('collectionDialog.viewOn')"
                                    :options="sourceOptions"
                                />
                            </div>
                            <span class="mt-2">{{ $t("collectionDialog.pipeline") }}</span>
                            <div
                                :aria-invalid="problemOf('pipeline') ? true : undefined"
                                :class="problemOf('pipeline') ? 'border-error' : 'border-divider'"
                                class="h-52 rounded-sm bg-background border"
                            >
                                <CodeEditor
                                    v-model="pipeline"
                                    :label="$t('collectionDialog.pipeline')"
                                />
                            </div>
                            <FieldError :text="problemOf('pipeline')" />
                        </TabsPanel>

                        <TabsPanel value="collation">
                            <CollationFields v-model="collation" />
                        </TabsPanel>
                    </div>
                </TabsRoot>

                <div class="flex justify-end gap-2">
                    <span class="grow" />
                    <ButtonRoot
                        @click="save"
                        :disabled="busy"
                        class="btn-primary"
                        data-testid="collection-save"
                    >
                        <ButtonContent>{{ $t("action.save") }}</ButtonContent>
                    </ButtonRoot>
                    <DialogClose class="btn-secondary">
                        {{ $t("action.cancel") }}
                    </DialogClose>
                </div>
            </form>
        </DialogContent>
    </DialogRoot>
</template>
