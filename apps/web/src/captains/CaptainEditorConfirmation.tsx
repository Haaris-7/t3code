import { T } from "gt-react";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog";
import { Button } from "../components/ui/button";

export function CaptainEditorConfirmation({
  open,
  onDismiss,
  onConfirm,
  replaceInstructions = false,
}: {
  open: boolean;
  onDismiss: () => void;
  onConfirm: () => void;
  replaceInstructions?: boolean;
}) {
  return (
    <AlertDialog
      open={open}
      onOpenChange={(open) => {
        if (!open) onDismiss();
      }}
    >
      <AlertDialogPopup>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {!replaceInstructions ? (
              <T>Discard unsaved changes?</T>
            ) : (
              <T>Replace role instructions?</T>
            )}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {!replaceInstructions ? (
              <T>Closing the editor will discard this draft.</T>
            ) : (
              <T>The new template will replace the role instructions you wrote.</T>
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button variant="outline" size="multiline" />}>
            <T>Keep editing</T>
          </AlertDialogClose>
          <Button size="multiline" variant="destructive" onClick={onConfirm}>
            {!replaceInstructions ? <T>Discard draft</T> : <T>Replace instructions</T>}
          </Button>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  );
}
