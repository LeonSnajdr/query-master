import { relaunch } from "@tauri-apps/plugin-process";
import { check } from "@tauri-apps/plugin-updater";
import { shallowRef } from "vue";
import { useI18n } from "vue-i18n";
import { inApp } from "@/api";
import { useNotices } from "@/composables/notices";

/** A check runs: "Check for updates" waits for it instead of starting a second one. */
const checking = shallowRef(false);

/**
 * Updates of the app, as in sast: every release on GitHub carries a signed `latest.json`, the
 * updater plugin compares it with the running version. A newer one is offered as a card; it is
 * downloaded, installed and the app starts again only when asked to.
 */
export function useUpdates() {
    const { t } = useI18n();
    const notices = useNotices();

    /**
     * Asked for, the card shows at once ("Checking for updates …") and turns into the outcome in
     * place: up to date (goes by itself), a newer version (stays, with "Install") or the failure
     * (stays until closed, with "Try again"). `quiet`: at the start, only a newer version is said.
     */
    async function checkForUpdate(quiet = false): Promise<void> {
        if (!inApp || checking.value) return;
        checking.value = true;
        const work = quiet ? undefined : notices.progress(t("update.checking"), "");
        try {
            const update = await check();
            const outcome = update
                ? {
                        kind: "info" as const,
                        title: t("update.available", { version: update.version }),
                        detail: update.body || undefined,
                        sticky: true,
                        actions: [{ label: t("update.install"), run: () => install(update) }]
                    }
                : { kind: "success" as const, title: t("update.latest"), detail: t("help.version", { version: __APP_VERSION__ }) };
            if (work) work.settle(outcome);
            else if (update) notices.notify(outcome);
        } catch (error) {
            work?.settle({
                kind: "error",
                title: t("update.failed"),
                detail: String(error),
                actions: [
                    { label: t("action.tryAgain"), run: () => checkForUpdate() },
                    { label: t("action.copy"), run: () => navigator.clipboard.writeText(String(error)), keep: true, copies: true }
                ]
            });
        } finally {
            checking.value = false;
        }
    }

    async function install(update: NonNullable<Awaited<ReturnType<typeof check>>>): Promise<void> {
        // A download half done can not be taken back: no "Stop".
        const work = notices.progress(t("update.installing", { version: update.version }), "");
        let total = 0;
        let done = 0;
        try {
            await update.downloadAndInstall((event) => {
                if (event.event === "Started") total = event.data.contentLength ?? 0;
                if (event.event === "Progress") done += event.data.chunkLength;
                work.update(done, total);
            });
            await relaunch();
        } catch (error) {
            notices.notify({
                kind: "error",
                title: t("update.installFailed", { version: update.version }),
                detail: String(error),
                actions: [{ label: t("action.copy"), run: () => navigator.clipboard.writeText(String(error)), keep: true, copies: true }]
            });
        } finally {
            work.finish();
        }
    }

    return { checking, checkForUpdate };
}
