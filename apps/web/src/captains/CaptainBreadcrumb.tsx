import { useAtomValue } from "@effect/atom-react";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { WorkspaceBreadcrumbItem } from "../components/WorkspaceBreadcrumb";
import { serverEnvironment } from "../state/server";
import { CaptainAvatar } from "./CaptainAvatar";

export function CaptainBreadcrumb({ environmentId, threadId }: ScopedThreadRef) {
  const gt = useGT();
  const settings = useAtomValue(serverEnvironment.settingsValueAtom(environmentId));
  const profile = settings?.captains?.find((item) => item.threadId === threadId);
  if (!profile) return null;
  const label = gt`Open Captain ${{ name: profile.name }}`;
  return (
    <WorkspaceBreadcrumbItem>
      <Link
        to="/captains"
        search={{ env: environmentId, id: threadId }}
        title={label}
        aria-label={label}
        className="rounded-md transition-transform hover:scale-110 focus-visible:ring-inset focus-visible:ring-2 focus-visible:ring-ring"
      >
        <CaptainAvatar avatar={profile.avatar} size={24} />
      </Link>
    </WorkspaceBreadcrumbItem>
  );
}
