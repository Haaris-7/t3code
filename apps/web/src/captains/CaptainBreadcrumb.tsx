import type { ScopedThreadRef } from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { CornerLeftUpIcon } from "lucide-react";

import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { WorkspaceBreadcrumbItem } from "../components/WorkspaceBreadcrumb";
import { CaptainAvatar } from "./CaptainAvatar";
import { useThreadCaptain } from "./useThreadCaptain";

export function CaptainBreadcrumb(threadRef: ScopedThreadRef) {
  const gt = useGT();
  const captain = useThreadCaptain(threadRef);
  if (captain === null) return null;

  const { environmentId, profile, isOwnThread } = captain;
  const name = profile.name || gt`Unnamed Captain`;
  const label = isOwnThread ? gt`Open Captain ${{ name }}` : gt`Return to Captain ${{ name }}`;

  return (
    <WorkspaceBreadcrumbItem>
      <SharedTooltipTrigger
        label={label}
        side="bottom"
        render={
          <Link
            to="/captains"
            search={{ env: environmentId, id: profile.threadId }}
            aria-label={label}
            className="inline-flex h-7 items-center gap-1 rounded-md px-0.5 transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          />
        }
      >
        {isOwnThread ? null : <CornerLeftUpIcon aria-hidden="true" className="size-3" />}
        <CaptainAvatar avatar={profile.avatar} size={24} />
      </SharedTooltipTrigger>
    </WorkspaceBreadcrumbItem>
  );
}
