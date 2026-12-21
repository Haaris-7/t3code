import type { CaptainProfile } from "@t3tools/contracts";
import { T, msg, useGT, useMessages } from "gt-react";
import { BrainIcon, CheckIcon, CopyIcon, EllipsisIcon, ForwardIcon } from "lucide-react";
import { createContext, use } from "react";
import { Button } from "../components/ui/button";
import { Menu, MenuTrigger, MenuPopup, MenuItem } from "../components/ui/menu";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { toastManager } from "../components/ui/toast";
import { useCopyToClipboard } from "../hooks/useCopyToClipboard";
import { CaptainAvatar } from "./CaptainAvatar";

export type CaptainRecipient = CaptainProfile & { readonly detail?: string };

export const CaptainReportContext = createContext<{
  recipients: readonly CaptainRecipient[];
  handOff: (recipient: CaptainProfile, text: string) => void;
  reuseAssignment: ((task: string) => void) | null;
  remember: ((text: string) => void) | null;
} | null>(null);

export function CaptainReportActions({
  text,
  allowHandOff,
  workerTitle,
}: {
  text: string;
  allowHandOff: boolean;
  workerTitle?: string;
}) {
  const gt = useGT();
  const m = useMessages();
  const actions = use(CaptainReportContext);
  const remember = actions?.remember;
  const { copyToClipboard, isCopied } = useCopyToClipboard({
    onError: () => toastManager.add({ type: "error", title: gt`Could not copy the report` }),
  });
  const attributedText = workerTitle ? `${workerTitle}\n\n${text}` : text;
  return (
    <>
      {allowHandOff && actions && actions.recipients.length > 0 && (
        <Menu>
          <MenuTrigger
            render={<Button size="compact" variant="ghost-muted" aria-label={gt`Hand off reply`} />}
          >
            <ForwardIcon />
            <span className="hidden @md:inline">
              {m(msg({ context: "submenu, move or share the thread" })`Hand off`)}
            </span>
          </MenuTrigger>
          <MenuPopup align="end">
            {actions.recipients.map((recipient) => (
              <MenuItem
                key={recipient.threadId}
                onClick={() => actions.handOff(recipient, attributedText)}
              >
                <CaptainAvatar avatar={recipient.avatar} size={22} />
                <span className="min-w-0 max-w-56">
                  <span className="block truncate" dir="auto">
                    {recipient.name}
                  </span>
                  {recipient.detail && (
                    <span className="block truncate text-xs text-muted-foreground" dir="auto">
                      {recipient.detail}
                    </span>
                  )}
                </span>
              </MenuItem>
            ))}
          </MenuPopup>
        </Menu>
      )}
      {workerTitle !== undefined ? (
        <>
          {remember && (
            <SharedTooltipTrigger
              label={gt`Add to memory`}
              render={
                <Button
                  size="icon-sm"
                  variant="ghost-muted"
                  aria-label={gt`Add to memory`}
                  onClick={() => remember(attributedText)}
                />
              }
            >
              <BrainIcon />
            </SharedTooltipTrigger>
          )}
          <Button
            variant="ghost-muted"
            size="sm-touch"
            aria-label={gt`Copy report`}
            onClick={() => copyToClipboard(text)}
          >
            {isCopied ? <CheckIcon /> : <CopyIcon />}
            <span className="hidden @md/crew:inline">
              {isCopied ? gt`Copied` : gt`Copy report`}
            </span>
          </Button>
        </>
      ) : (
        <Menu>
          <MenuTrigger
            render={<Button size="icon-xs" variant="ghost-muted" aria-label={gt`Update actions`} />}
          >
            {isCopied ? <CheckIcon /> : <EllipsisIcon />}
          </MenuTrigger>
          <MenuPopup align="end">
            <MenuItem onClick={() => void copyToClipboard(text)}>
              <CopyIcon />
              <T>Copy text</T>
            </MenuItem>
            {remember && (
              <MenuItem onClick={() => remember(attributedText)}>
                <BrainIcon />
                <T>Add to memory</T>
              </MenuItem>
            )}
          </MenuPopup>
        </Menu>
      )}
      <span className="sr-only" role="status">
        {isCopied ? (workerTitle === undefined ? gt`Copied` : gt`Report copied`) : null}
      </span>
    </>
  );
}
