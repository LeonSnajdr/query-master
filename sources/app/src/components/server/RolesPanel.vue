<script setup lang="ts">
import { ButtonContent, ButtonRoot } from "@vuetify/v0";
import { computed, onMounted, ref, shallowRef, useTemplateRef } from "vue";
import { useI18n } from "vue-i18n";
import { backend, errorMessage } from "@/api";
import ErrorState from "@/components/ErrorState.vue";
import FieldError from "@/components/FieldError.vue";
import SectionMessage from "@/components/SectionMessage.vue";
import IconButton from "@/components/IconButton.vue";
import RoleRows from "@/components/server/RoleRows.vue";
import ChoiceField from "@/components/ChoiceField.vue";
import { useDialogs } from "@/composables/dialogs";
import { useFormCheck } from "@/composables/formCheck";
import { useMessages } from "@/composables/messages";
import { isDoc } from "@/shell/ejson";
import type { Doc } from "@/shell/ejson";
import { BUILTIN_ROLES, PRIVILEGE_ACTIONS, roleCommand, roleFormOf } from "@/shell/users";
import type { PrivilegeForm, RoleForm } from "@/shell/users";
import { useConnectionsStore } from "@/stores/connections";
import type { WorkTab } from "@/stores/tabs";

/** The roles a database defines: privileges on resources and roles they inherit. */
const props = defineProps<{
    tab: WorkTab;
}>();

const { t } = useI18n();
const { say } = useMessages();
const dialogs = useDialogs();
const connections = useConnectionsStore();

const roles = shallowRef<Doc[]>([]);
const roleNames = shallowRef<string[]>([]);
const selected = shallowRef<string>();
const form = ref<RoleForm>({ role: "", privileges: [], roles: [] });
/** The actions of each privilege row as typed: comma separated. */
const actionTexts = ref<string[]>([]);
/** The list could not be read: said in place of the page. */
const loadError = shallowRef<string>();
/** What the server said to the last save or drop, beside the buttons. */
const error = shallowRef<string>();
const formElement = useTemplateRef("formElement");
const check = useFormCheck(formElement);
const nameMissing = computed(() => check.tried.value && !form.value.role.trim());
const busy = shallowRef(false);

const existing = computed(() => selected.value !== undefined);
const databases = computed(() => connections.sessions[props.tab.connectionId]?.databases.map(database => database.name) ?? []);
const kindOptions = computed(() => (["namespace", "cluster", "any"] as const).map(value => ({ value, label: t(`roles.resource.${value}`) })));
const databaseOptions = computed(() => databases.value.map(name => ({ value: name, label: name })));

/** The collections of the database a privilege names, read when first asked, as choices. */
function collectionOptions(database: string) {
    const name = database.trim();
    if (!name) return [];
    return connections.collectionsOf(props.tab.connectionId, name).map(collection => ({ value: collection, label: collection }));
}
const actionChoices = PRIVILEGE_ACTIONS.map(action => ({ value: action, label: action }));
const unknownActions = computed(() => actionTexts.value.flatMap(splitActions).filter(action => !PRIVILEGE_ACTIONS.includes(action)));

function splitActions(text: string): string[] {
    return text.split(/[\s,]+/).map(item => item.trim()).filter(Boolean);
}

/** An action chosen from the list joins those typed, once. */
function addAction(position: number, action: string) {
    const actions = splitActions(actionTexts.value[position] ?? "");
    if (!actions.includes(action)) actions.push(action);
    actionTexts.value[position] = actions.join(", ");
}

/** Until the first answer the list says it loads, not that there is nothing. */
const loaded = shallowRef(false);

async function load() {
    try {
        const reply = await backend.runCommand(props.tab.connectionId, props.tab.database, { rolesInfo: 1, showPrivileges: true, showBuiltinRoles: false });
        roles.value = (Array.isArray(reply.roles) ? reply.roles.filter(isDoc) : []).sort((a, b) => String(a.role).localeCompare(String(b.role)));
        roleNames.value = [...new Set([...roles.value.map(role => String(role.role)), ...BUILTIN_ROLES.map(role => role.role)])].sort((a, b) => a.localeCompare(b));
        loadError.value = undefined;
    } catch (cause) {
        loadError.value = say(errorMessage(cause));
    } finally {
        loaded.value = true;
    }
}

function choose(role?: Doc) {
    selected.value = role ? String(role.role) : undefined;
    form.value = role ? roleFormOf(role) : { role: "", privileges: [newPrivilege()], roles: [] };
    actionTexts.value = form.value.privileges.map(privilege => privilege.actions.join(", "));
    error.value = undefined;
    check.reset();
}

function newPrivilege(): PrivilegeForm {
    return { kind: "namespace", db: props.tab.database, collection: "", actions: [] };
}

function addPrivilege() {
    form.value.privileges.push(newPrivilege());
    actionTexts.value.push("");
}

function removePrivilege(position: number) {
    form.value.privileges.splice(position, 1);
    actionTexts.value.splice(position, 1);
}

async function save() {
    if (!await check.attempt(form.value.role.trim() !== "")) return;
    error.value = undefined;
    busy.value = true;
    try {
        const privileges = form.value.privileges.map((privilege, position) => ({ ...privilege, actions: splitActions(actionTexts.value[position] ?? "") }));
        await backend.runCommand(props.tab.connectionId, props.tab.database, roleCommand({ ...form.value, privileges }, props.tab.database, existing.value));
        const name = form.value.role.trim();
        await load();
        choose(roles.value.find(role => role.role === name));
    } catch (cause) {
        error.value = say(errorMessage(cause));
    } finally {
        busy.value = false;
    }
}

async function drop() {
    const name = selected.value;
    if (name === undefined) return;
    const confirmed = await dialogs.confirm({ title: t("roles.drop.title"), text: t("roles.drop.text", { name, database: props.tab.database }), action: t("action.drop") });
    if (!confirmed) return;
    try {
        await backend.runCommand(props.tab.connectionId, props.tab.database, { dropRole: name });
        await load();
        choose();
    } catch (cause) {
        error.value = say(errorMessage(cause));
    }
}

onMounted(async () => {
    await load();
    choose(roles.value[0]);
});
</script>

<template>
    <ErrorState
        v-if="loadError"
        :detail="loadError"
        :title="$t('page.loadFailed')"
        data-testid="role-load-error"
    >
        <ButtonRoot
            @click="load"
            class="btn-primary h-7! text-[12px]"
        >
            <ButtonContent>{{ $t("action.reload") }}</ButtonContent>
        </ButtonRoot>
    </ErrorState>
    <div
        v-else
        class="h-full flex min-h-0"
    >
        <aside class="w-60 shrink-0 flex flex-col border-r border-divider">
            <div class="h-9 shrink-0 flex items-center gap-0.5 px-3">
                <IconButton
                    @click="choose()"
                    :label="$t('roles.new')"
                    data-testid="role-new"
                    icon="i-lucide-shield-plus"
                    tint="text-success"
                >
                    {{ $t("roles.new") }}
                </IconButton>
                <span class="grow" />
                <IconButton
                    @click="load"
                    :label="$t('action.refresh')"
                    icon="i-lucide-refresh-cw"
                />
            </div>
            <ul
                :aria-label="$t('roles.list')"
                class="grow min-h-0 overflow-y-auto m-0 p-0 list-none"
            >
                <li
                    v-for="role in roles"
                    :key="String(role.role)"
                >
                    <button
                        @click="choose(role)"
                        :class="selected === role.role ? 'bg-primary/20 text-on-surface-strong' : 'hover:bg-on-surface/5'"
                        class="w-full px-3 py-1 flex items-center gap-2 text-left"
                        data-testid="role-item"
                        type="button"
                    >
                        <span class="i-lucide-shield size-4 shrink-0" />
                        <span class="truncate">{{ role.role }}</span>
                    </button>
                </li>
                <li
                    v-if="roles.length === 0"
                    class="px-3 py-2 text-on-surface-variant"
                >
                    {{ $t(loaded ? "roles.none" : "choice.loading") }}
                </li>
            </ul>
        </aside>

        <form
            ref="formElement"
            @submit.prevent="save"
            class="grow min-w-0 overflow-y-auto px-6 py-4 flex flex-col gap-4 max-w-220"
        >
            <h2 class="m-0 text-[17px] font-normal text-on-surface-strong">
                {{ existing ? $t("roles.edit", { name: selected }) : $t("roles.create", { database: tab.database }) }}
            </h2>
            <SectionMessage
                :text="error"
                data-testid="role-error"
            />
            <div class="form-grid">
                <span>{{ $t("roles.name") }}:</span>
                <input
                    v-model="form.role"
                    :aria-invalid="nameMissing || undefined"
                    :class="nameMissing ? 'field-invalid' : ''"
                    :disabled="existing"
                    class="field disabled:opacity-60"
                    data-testid="role-name-field"
                    spellcheck="false"
                />
                <FieldError
                    :text="nameMissing ? $t('roles.error.name') : undefined"
                    class="col-start-2 -mt-1.5"
                />
            </div>

            <div class="flex flex-col gap-1.5">
                <span>{{ $t("roles.privileges") }}</span>
                <div
                    v-for="(privilege, position) in form.privileges"
                    :key="position"
                    class="flex flex-col gap-1.5 p-2.5 rounded-sm border border-divider"
                    data-testid="privilege-row"
                >
                    <div class="flex items-center gap-1.5">
                        <div class="w-36">
                            <ChoiceField
                                v-model="privilege.kind"
                                :label="$t('roles.resource')"
                                :options="kindOptions"
                            />
                        </div>
                        <template v-if="privilege.kind === 'namespace'">
                            <div class="w-44">
                                <ChoiceField
                                    v-model="privilege.db"
                                    :label="$t('roles.database')"
                                    :options="databaseOptions"
                                    :placeholder="$t('roles.database.any')"
                                    free
                                />
                            </div>
                            <div class="grow min-w-0">
                                <ChoiceField
                                    v-model="privilege.collection"
                                    :label="$t('roles.collection')"
                                    :options="collectionOptions(privilege.db)"
                                    :placeholder="$t('roles.collection.any')"
                                    free
                                />
                            </div>
                        </template>
                        <span
                            v-else
                            class="grow"
                        />
                        <IconButton
                            @click="removePrivilege(position)"
                            :label="$t('roles.removePrivilege')"
                            icon="i-lucide-x"
                        />
                    </div>
                    <div class="flex items-center gap-1.5">
                        <input
                            v-model="actionTexts[position]"
                            :aria-label="$t('roles.actions')"
                            :placeholder="$t('roles.actions.placeholder')"
                            class="field grow font-mono"
                            data-testid="privilege-actions"
                            spellcheck="false"
                        />
                        <div class="w-52 shrink-0">
                            <!-- Keyed by the text: after each choice it shows its placeholder again. -->
                            <ChoiceField
                                :key="actionTexts[position]"
                                @update:modelValue="(action: string) => addAction(position, action)"
                                :label="$t('roles.addAction')"
                                :modelValue="''"
                                :options="actionChoices"
                                :placeholder="$t('roles.addAction')"
                                data-testid="privilege-add-action"
                            />
                        </div>
                    </div>
                </div>
                <ButtonRoot
                    @click="addPrivilege"
                    class="btn-ghost self-start"
                >
                    <ButtonContent class="inline-flex items-center gap-1.5">
                        <span class="i-lucide-plus" />{{ $t("roles.addPrivilege") }}
                    </ButtonContent>
                </ButtonRoot>
                <p
                    v-if="unknownActions.length > 0"
                    class="m-0 text-warning"
                >
                    {{ $t("roles.unknownActions", { actions: unknownActions.join(", ") }) }}
                </p>
            </div>

            <div class="flex flex-col gap-1.5">
                <span>{{ $t("roles.inherited") }}</span>
                <RoleRows
                    v-model="form.roles"
                    :databases
                    :roleNames
                />
            </div>

            <div class="flex gap-2">
                <ButtonRoot
                    @click="save"
                    :disabled="busy"
                    class="btn-primary"
                    data-testid="role-save"
                >
                    <ButtonContent>{{ $t(existing ? "action.save" : "action.create") }}</ButtonContent>
                </ButtonRoot>
                <ButtonRoot
                    v-if="existing"
                    @click="drop"
                    :disabled="busy"
                    class="btn-secondary"
                    data-testid="role-drop"
                >
                    <ButtonContent>{{ $t("roles.drop") }}</ButtonContent>
                </ButtonRoot>
            </div>
        </form>
    </div>
</template>
