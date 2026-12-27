import { nextTick, shallowRef } from "vue";
import type { Ref } from "vue";

const FOCUSABLE = "input:not([disabled]), textarea:not([disabled]), [contenteditable=true], button:not([disabled]), [tabindex]:not([tabindex='-1'])";

/**
 * The one way forms check their fields: nothing is said while the user fills them in; the first
 * try to submit shows every problem under its field and puts the cursor into the first one, and
 * from then on the problems follow the input. The submit button stays enabled (a disabled button
 * does not say why).
 */
export function useFormCheck(root: Readonly<Ref<HTMLElement | null | undefined>>) {
    const tried = shallowRef(false);

    /** A try to submit: `true` when the form may go, else the cursor goes to the first problem. */
    async function attempt(valid: boolean): Promise<boolean> {
        tried.value = true;
        if (valid) return true;
        await nextTick();
        // A framed wrapper (a choice field, an editor) passes the cursor to what can take it inside.
        const first = root.value?.querySelector<HTMLElement>("[aria-invalid=true]");
        const target = first?.matches(FOCUSABLE) ? first : first?.querySelector<HTMLElement>(FOCUSABLE);
        target?.focus();
        return false;
    }

    /** A fresh form: no problems shown. */
    function reset(): void {
        tried.value = false;
    }

    return { tried, attempt, reset };
}
