import type { CaptainProfile } from "@t3tools/contracts";
import { T, useGT, Var } from "gt-react";
import { useState } from "react";
import { Button } from "../components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../components/ui/dialog";
import { Textarea } from "../components/ui/textarea";
import { cn } from "../lib/utils";
import { CaptainEditorConfirmation } from "./CaptainEditorConfirmation";

export function CaptainMemory({
  profile,
  addition,
  busy,
  canEdit,
  onSave,
  onClose,
}: {
  profile: CaptainProfile;
  addition: string;
  busy: boolean;
  canEdit: boolean;
  onSave: (memory: string) => Promise<void>;
  onClose: () => void;
}) {
  const gt = useGT();
  const [original, setOriginal] = useState(profile.memory);
  const initialMemory = [original, addition].filter(Boolean).join("\n\n");
  const [memory, setMemory] = useState(initialMemory);
  const conflict = original !== profile.memory;
  const tooLong = memory.length > 8000;
  const canSave = canEdit && !busy && !tooLong && !conflict && memory.trim() !== original;
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  function requestClose() {
    if (busy || confirmDiscard) return;
    if (memory !== initialMemory) setConfirmDiscard(true);
    else onClose();
  }

  return (
    <Dialog
      open
      disablePointerDismissal
      onOpenChange={(open, details) => {
        if (!open) {
          details.cancel();
          requestClose();
        }
      }}
    >
      <DialogPopup showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>{addition ? gt`Add to memory` : gt`Edit memory`}</DialogTitle>
          <DialogDescription>
            <T>
              These notes go to <Var>{profile.name}</Var> on future turns. Anyone who can read
              environment settings can see them. Keep secrets out.
            </T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <Textarea
            rows={10}
            value={memory}
            aria-label={gt`Memory`}
            aria-invalid={tooLong}
            disabled={busy}
            onChange={(event) => setMemory(event.target.value)}
            onKeyDown={(event) => {
              if (
                (event.ctrlKey || event.metaKey) &&
                event.key === "Enter" &&
                !event.nativeEvent.isComposing &&
                canSave
              ) {
                event.preventDefault();
                void onSave(memory.trim());
              }
            }}
          />
          <div
            className={cn(
              "mt-2 text-right text-xs tabular-nums",
              tooLong ? "text-destructive" : "text-muted-foreground",
            )}
          >
            {memory.length.toLocaleString()} / {(8000).toLocaleString()}
          </div>
          {conflict && (
            <div role="alert" className="mt-2 space-y-2 text-sm">
              <p>
                <T>
                  Memory changed while you were editing. Copy any changes you want to keep before
                  reloading.
                </T>
              </p>
              <Button
                variant="outline"
                onClick={() => {
                  setOriginal(profile.memory);
                  setMemory([profile.memory, addition].filter(Boolean).join("\n\n"));
                }}
              >
                <T>Reload memory</T>
              </Button>
            </div>
          )}
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={requestClose}>
            <T>Cancel</T>
          </Button>
          <Button disabled={!canSave} onClick={() => void onSave(memory.trim())}>
            <T>Save memory</T>
          </Button>
        </DialogFooter>
        <CaptainEditorConfirmation
          open={confirmDiscard}
          onDismiss={() => setConfirmDiscard(false)}
          onConfirm={onClose}
        />
      </DialogPopup>
    </Dialog>
  );
}
