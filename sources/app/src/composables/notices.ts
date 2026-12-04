import { computed, reactive } from "vue";

/** What a notice is about; it decides its symbol, its color and how long its card stays. */
export type NoticeKind = "success" | "info" | "warning" | "error" | "progress";

/** A button in a notice's card, e.g. "Open folder", "Copy", "Stop". */
export interface NoticeAction {
    label: string;
    run: () => unknown;
    /** The card stays after the action (e.g. "Copy" of an error); otherwise it closes. */
    keep?: boolean;
    /** It copies: its button says "Copied" for a moment after. */
    copies?: boolean;
}

export interface Notice {
    id: number;
    kind: NoticeKind;
    title: string;
    detail?: string;
    actions: NoticeAction[];
    /** When it came, for the history. */
    at: Date;
    read: boolean;
    /** Shown as a card at the bottom right (else only in the history behind the bell). */
    card: boolean;
    /** Its card made room for newer ones before it was read: counted below the cards as "more behind the bell". */
    bumped?: boolean;
    /** Milliseconds the card stays; `0` until it is closed. */
    lifetime: number;
    /** A piece of work that runs: how far it got (`total` 0 when the end is not known). */
    done?: number;
    total?: number;
}

/**
 * How long a card stays. An error stays until it is closed (as JetBrains): it must not go by
 * unseen. Work that runs, and what is `sticky`, stays as well.
 */
const LIFETIME: Record<NoticeKind, number> = { success: 4000, info: 6000, warning: 12000, error: 0, progress: 0 };
/** Cards at once; a newer one pushes the oldest into the history behind the bell, none waits. */
export const VISIBLE_CARDS = 3;
const HISTORY_LIMIT = 200;

let nextId = 1;

const state = reactive({
    /** Newest first: the session's history, and the cards among them. */
    notices: [] as Notice[],
    /** The list behind the bell is open: no cards then (as VS Code), what comes goes into the list. */
    centerOpen: false
});

/**
 * The app's notices, for what has no place of its own in the window: a card at the bottom right for
 * the outcome of work and for problems, progress as a card with "Stop" instead of a dialog, and
 * everything of the session in the history behind the bell. The status bar shows state only, never
 * a message; what a click on a visible thing answers is shown at that thing (a count beside the
 * range of the result, "Copied" on the copy button), what a dialog answers in the dialog.
 */
export function useNotices() {
    function add(input: { kind: NoticeKind; title: string; detail?: string; actions?: NoticeAction[]; sticky?: boolean }, card: boolean): Notice {
        // With the list open a notice shows there, read, instead of as a card (work that runs keeps its card for later).
        const intoList = card && state.centerOpen && input.kind !== "progress";
        if (card && !intoList) makeRoom();
        state.notices.unshift({
            id: nextId++,
            kind: input.kind,
            title: input.title,
            detail: input.detail,
            actions: input.actions ?? [],
            at: new Date(),
            read: intoList,
            card: card && !intoList,
            lifetime: input.sticky ? 0 : LIFETIME[input.kind]
        });
        if (state.notices.length > HISTORY_LIMIT) state.notices.splice(HISTORY_LIMIT);
        // The reactive copy, so later changes (progress) show.
        return state.notices[0]!;
    }

    /** One card less than allowed: the oldest one that does not run goes behind the bell. */
    function makeRoom(): void {
        const shown = state.notices.filter(notice => notice.card);
        if (shown.length < VISIBLE_CARDS) return;
        const oldest = shown.findLast(notice => notice.kind !== "progress");
        if (!oldest) return;
        oldest.card = false;
        oldest.bumped = true;
    }

    /** The outcome of work or a problem: a card, and an entry in the history. */
    /** `sticky`: the card stays until it is closed or answered, whatever its kind. */
    function notify(input: { kind: Exclude<NoticeKind, "progress">; title: string; detail?: string; actions?: NoticeAction[]; sticky?: boolean }): Notice {
        return add(input, true);
    }

    /** A piece of work that runs, with a way to stop it (if it can be stopped); `finish` takes it away again. */
    function progress(title: string, detail: string, stop?: NoticeAction) {
        const notice = add({ kind: "progress", title, detail, actions: stop ? [{ ...stop, keep: true }] : [] }, true);
        notice.done = 0;
        notice.total = 0;
        return {
            notice,
            update(done: number, total?: number) {
                notice.done = done;
                if (total !== undefined) notice.total = total;
            },
            finish() {
                remove(notice.id);
            },
            /**
             * The same card turns into the outcome (as VS Code's "Checking for updates…"): no second
             * card, nothing moves. Unlike `finish`, the outcome stays in the history.
             */
            settle(outcome: { kind: Exclude<NoticeKind, "progress">; title: string; detail?: string; actions?: NoticeAction[]; sticky?: boolean }) {
                notice.kind = outcome.kind;
                notice.title = outcome.title;
                notice.detail = outcome.detail;
                notice.actions = outcome.actions ?? [];
                notice.done = undefined;
                notice.total = undefined;
                notice.at = new Date();
                notice.read = state.centerOpen;
                notice.lifetime = outcome.sticky ? 0 : LIFETIME[outcome.kind];
            }
        };
    }

    /** The card goes; the notice stays in the history (a running piece of work goes on in the status bar). */
    function dismiss(id: number): void {
        const notice = state.notices.find(item => item.id === id);
        if (notice) notice.card = false;
    }

    /** Every card goes, e.g. with Esc (work that runs goes on in the status bar). */
    function dismissAll(): void {
        for (const notice of state.notices) notice.card = false;
    }

    /** The card of a notice shows again, e.g. of the work that runs, from the status bar. */
    function reopen(id: number): void {
        const notice = state.notices.find(item => item.id === id);
        if (!notice) return;
        makeRoom();
        notice.card = true;
    }

    /** Opens or closes the list behind the bell; opening takes the cards into it. */
    function setCenterOpen(open: boolean): void {
        state.centerOpen = open;
        if (!open) return;
        for (const notice of state.notices) {
            if (notice.kind !== "progress") notice.card = false;
        }
    }

    /** Takes a notice out of the history (its ✕ there); work that runs stays. */
    function forget(id: number): void {
        const notice = state.notices.find(item => item.id === id);
        if (notice && notice.kind !== "progress") remove(id);
    }

    function remove(id: number): void {
        const index = state.notices.findIndex(item => item.id === id);
        if (index !== -1) state.notices.splice(index, 1);
    }

    function markAllRead(): void {
        for (const notice of state.notices) {
            notice.read = true;
            notice.bumped = false;
        }
    }

    /** Empties the history; work that still runs stays. */
    function clear(): void {
        state.notices = state.notices.filter(notice => notice.kind === "progress");
    }

    const cards = computed(() => state.notices.filter(notice => notice.card));
    const history = computed(() => state.notices.filter(notice => notice.kind !== "progress"));
    const unread = computed(() => history.value.filter(notice => !notice.read));
    const running = computed(() => state.notices.filter(notice => notice.kind === "progress"));
    /** Pushed out by newer cards and not read yet. */
    const bumped = computed(() => state.notices.filter(notice => notice.bumped && !notice.read));

    return { state, cards, history, unread, running, bumped, notify, progress, dismiss, dismissAll, reopen, setCenterOpen, forget, markAllRead, clear };
}
