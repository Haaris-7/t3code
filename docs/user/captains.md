# Captains

A Captain is a regular T3 thread with a standing brief, editable memory and a crew of delegated threads. Use one when you keep returning to the same responsibility, such as release checks or bug triage.

## Start a Captain

Open **Captains** in the sidebar or run **Open Captains** in the command palette. Choose the environment where you want the work to run. Pick a template or **Write my own**, then choose a project, model and permission mode. Changing the portrait leaves the instructions alone. Under **Memory and worker settings**, set the worker limit, choose a shared checkout or separate Git worktrees, and write any notes you want the Captain to remember. Creating a Captain starts no model work until you send a message or schedule one.

To keep an existing conversation, open it and run **Make this thread a Captain** from the command palette. Promotion keeps the project, history, model and permissions. You can also choose **Promote a thread** in the workspace and search by title, project or branch.

To go back to a Captain later, search for its name in the command palette. With five or more Captains, the roster also has a picker that searches names, projects and standing briefs. On a phone, tap the selected Captain’s name to open it.

## Work with a crew

Send a goal in the briefing area. **Get digest** and **Delegate** put editable prompts in the message box. While a Captain is working, **Queue** saves a message for the next turn. Choose **Steer now** to redirect a supported running turn, or **Stop turn** to interrupt it. A queued message can start as soon as that turn ends. Open the full thread for attachments, approvals, diffs, terminal access and model changes. Select the portrait in the thread header to return.

A Captain can use [native delegation](./subagents.md) when the selected provider has access to T3 tools. The worker limit applies to new T3 delegations from that Captain. It does not stop existing work, limit provider-internal agents or cap total cost. Use separate worktrees for independent changes in the same Git repository. Shared workers see the same files.

Use the arrows in **Briefing** to revisit earlier updates. Select **Latest** to catch up. Expand a crew member to read or copy the report, or open its thread to see how it got there. Larger crews have search and status filters. **Needs you** links to pending requests and plans. The latest task list appears when the provider reports one.

Choose **Hand off** on a reply or an expanded worker report to quote it in another Captain’s draft on the same environment. A worker report includes the assignment title so the recipient can tell where the finding came from. Expand the quote to review it, then write what the recipient should do. The handoff keeps existing draft text and waits for you to send. The recipient keeps its own history and permissions.

The briefing and the full thread share a draft. Open the thread to attach files or add other context. If a draft already has attachments, finish it in the thread so they are included.

## Remember decisions and schedule check-ins

Edit **Memory** to keep project conventions and decisions available on future turns. Choose **Add to memory** from the update menu or an expanded worker report, then trim the text and save. Notes and role instructions live in the environment's settings and are supplied to the provider. Treat them as shared configuration. Keep secrets out of them.

If two people edit different fields, the profile editor keeps both changes. If the same field changes elsewhere, copy your draft before choosing **Reload**. It restores the conflicting fields and keeps your other edits.

Under **Schedules**, add a name and a prompt, choose a time and select the days to run. The time you enter uses the server’s time zone. The next run appears in your local time. Keep the server running for scheduled messages to go out.

You can edit, pause and resume check-ins here. Editing a paused check-in keeps it paused. Select its title to open the full task settings.

**Disable role** leaves the conversation open and turns off the saved instructions for subsequent turns. **Remove** also erases the profile and memory. Both leave existing schedules and workers in place. Pause check-ins separately to stop recurring requests. Deleting the thread cleans up its profile and bound schedules.

The Captains workspace is part of this fork's web client and the Electron app that loads it. Use the web client on a phone for the same controls. Run the matching server from this fork to save profiles.
