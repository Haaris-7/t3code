# Captains

A Captain is a regular T3 thread with a standing brief, editable memory and a crew of delegated threads. Use one when you keep returning to the same responsibility, such as release checks or bug triage.

## Start a Captain

Open **Captains** in the sidebar or run **Open Captains** in the command palette. Choose the environment where you want the work to run. Pick a role, then choose a project, model and permission mode. Under **Advanced**, set the worker limit, choose a shared checkout or separate Git worktrees, and write any notes you want the Captain to remember. Creating a Captain starts no model work until you send a message or schedule one.

To keep an existing conversation, open it and run **Make this thread a Captain** from the command palette. Promotion keeps the project, history, model and permissions. You can also pick **Promote a thread** in the workspace.

## Work with a crew

Send a goal in the briefing area. **Get digest** and **Delegate** put editable prompts in the message box. Sending while the Captain is busy queues the message. Open the full thread for live steering, attachments, approvals, diffs, terminal access and model changes. Select the portrait in the thread header to return.

A Captain can use [native delegation](./subagents.md) when the selected provider has access to T3 tools. The worker limit applies to new T3 delegations from that Captain. It does not stop existing work, limit provider-internal agents or cap total cost. Use separate worktrees for independent changes in the same Git repository. Shared workers see the same files.

Read the latest update in **Briefing** and open a crew member for the full report. **Needs you** links to pending requests and plans. The latest task list appears when the provider reports one.

Choose **Hand off** on a reply to quote it in another Captain’s draft on the same environment. Review the text, add instructions and send when ready. The recipient keeps its own history and permissions. Switching Captains keeps drafts while the workspace stays open.

## Remember decisions and schedule check-ins

Edit **Memory** to keep project conventions and decisions available on future turns. Notes and role instructions live in the environment's settings and are supplied to the provider. Treat them as shared configuration. Keep secrets out of them.

Use **Schedules** to send a prompt daily or on weekdays in the server’s time zone. The server must be running. Select a check-in to change it in Scheduled tasks, or pause it from the workspace.

**Disable role** leaves the conversation open and turns off the saved instructions for subsequent turns. **Remove** also erases the profile and memory. Both leave existing schedules and workers in place. Pause check-ins separately to stop recurring requests. Deleting the thread cleans up its profile and bound schedules.

The Captains workspace is part of this fork's web client and the Electron app that loads it. Use the web client on a phone for the same controls. Run the matching server from this fork to save profiles.
