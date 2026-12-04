import { Button } from "@/components/ui/button";
import { Loading } from "@/components/ui/spinner";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { dismissUpdate, installUpdate, useUpdate } from "@/lib/updater";
import { MarkdownView } from "@/viewers/markdown";

/** The dialog showing an available update's changelog with a one-click install, or the result of a manual check. */
export function UpdatePrompt() {
  const { update, open, installing, checking, message } = useUpdate();
  if (checking) {
    return (
      <Dialog open onOpenChange={(o) => !o && dismissUpdate()}>
        <DialogContent>
          <DialogTitle className="text-[14px] font-medium">Updates</DialogTitle>
          <DialogDescription asChild>
            <Loading label="Checking for updates…" className="px-0 text-[12px]" />
          </DialogDescription>
        </DialogContent>
      </Dialog>
    );
  }
  return (
    <Dialog open={!!(open || message)} onOpenChange={(o) => !o && !installing && dismissUpdate()}>
      <DialogContent className={message ? undefined : "max-w-2xl"}>
        <DialogTitle className="text-[14px] font-medium">{message ? "Updates" : `layer8 ${update?.version} is available`}</DialogTitle>
        <DialogDescription className="text-[12px] text-muted-foreground">
          {message ?? `You have ${update?.currentVersion}. Sessions keep running: the daemon switches to the new version once none is busy.`}
        </DialogDescription>
        {!message && update?.body && (
          <div className="max-h-[50vh] overflow-y-auto rounded-md border p-3 text-[13px]">
            <MarkdownView text={update.body} />
          </div>
        )}
        <div className="flex justify-end gap-2">
          {message ? (
            <Button size="sm" onClick={dismissUpdate}>
              OK
            </Button>
          ) : (
            <>
              <Button size="sm" variant="ghost" disabled={installing} onClick={dismissUpdate}>
                Later
              </Button>
              <Button size="sm" disabled={installing} onClick={installUpdate} autoFocus>
                {installing ? "Installing…" : "Install and restart"}
              </Button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
