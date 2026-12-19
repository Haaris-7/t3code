import { createFileRoute } from "@tanstack/react-router";
import { CaptainsPage } from "../captains/CaptainsPage";

export const Route = createFileRoute("/_chat/captains")({
  validateSearch: (raw: Record<string, unknown>) => ({
    ...(typeof raw.env === "string" && raw.env ? { env: raw.env } : {}),
    ...(typeof raw.id === "string" && raw.id ? { id: raw.id } : {}),
    ...(typeof raw.promote === "string" && raw.promote ? { promote: raw.promote } : {}),
  }),
  component: CaptainsPage,
});
