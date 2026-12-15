# MultiRoombaRover permissions and access outline

Replace fragmented feature grants, VIP verification, and user moderation flags with one server-enforced permission system. Keep administration simple and put rover actions where drivers use them.

## Permission model

- Each independently grantable capability declares a stable key, label, description, and initial default. Future features use the same registry and appear automatically in the admin and request interfaces.
- Admins can change the server-wide default. Each user has one setting per permission: **Use default**, **Allow**, or **Deny**. A default change applies immediately to everyone inheriting it.
- Start fresh. Do not migrate old permissions, VIP status, mutes, or deterrence bans. Retire the VIP verification and Discord approval workflow.

## Scope and enforcement

- Inventory all current access checks. Audio-file playback, microphone, MIDI, accessories, activities, private-rover access, external spectating, and multiple driver tabs are starting points for that review.
- Use **Can use site** for site-level bans and **Can chat** for sending text and typing indicators. Microphone and playback permissions can be changed independently.
- When **Can use site** is denied, show the same experience deterred users see today. The effective permission triggers that experience on an active session and on reconnect.
- Check effective access on the server across web and chat entry points. Apply changes to connected users and active operations, including stopping a live mic on revocation. Keep current-driver, turn, hardware, private-rover, and lockdown rules where applicable.
- Add **Restricted** mode. Users with **Access the site in Restricted mode** follow Open mode rules. Everyone else follows Admin mode rules and can request access from the existing mode overlay. Feature permissions still apply.

## Admin Users tab and chat

- **Users** opens with search. Selecting a user shows effective permissions, with site and chat first. Show the inherited value directly in the selector, such as **Use default (allowed)**. Keep sensitive identity tools under their existing lockdown-admin restriction.
- **Defaults** lets admins change each permission’s server-wide default. **Requests** lists the user and requested permission with Approve and Decline. Approval uses the same setter as a direct admin edit. Show the outcome to the requester and avoid duplicate pending requests.
- Extend the existing admin `permissions` chat command to list permissions, inspect a user, grant, revoke, and reset to default. Reply with the matched user, permission, and effective result.

## Driver Access tab

1. Replace VIP with **Access**. At the top, show permissions the user lacks, with a Request action or Pending status.
2. Put granted permissions in a compact, collapsible, scrollable list.
3. Keep the existing private-rover request control and per-rover pending state at the bottom.

## HUD and User options

- Use the existing HUD styling for the bottom-right stack. Keep the current **Chat** button and place **Mic** and **Music** beside it.
- **Mic** is a push-to-talk button. Press and hold to transmit, release to stop, and show live status on the button itself. A separate chevron beside it expands only the **Open mic** toggle. Keyboard push-to-talk works with the menu open or closed.
- **Music** opens one menu containing the MIDI beeper player card and the audio-file player with file selection, Play, Stop, and playback status. Mic, MIDI, and audio-file playback each use their own permission.
- Rename **Page settings** to **User options**. Give everyone the chat profile image URL setting and preserve saved URLs.

## Rover learning follow-up

Keep only the recording functionality. Remove learning-driven rover control and all rover learning UI, including the VIP card, model selector, Start/Stop controls, and diagnostics display.

## Registered permissions

| Permission | Chat key | Initial default |
|---|---|---|
| Can use site | `site.access` | On |
| Can chat | `chat.send` | On |
| Drive rovers | `rover.drive` | On |
| Access the site in Restricted mode | `site.restricted-access` | Off |
| Drive open private rovers | `rover.drive-open-private` | Off |
| Use horn | `rover.sound-horn` | On |
| Use accessories | `rover.use-accessories` | On |
| Use rover mic | `rover.transmit-microphone` | Off |
| Play audio files | `rover.play-audio-file` | Off |
| Use MIDI beeper | `rover.play-midi` | Off |
| Use activity controls | `activities.control` | On |
| Operate lift | `lift.operate` | On |
| Operate Neato | `neato.operate` | On |
| Vote in barcode games | `barcode.vote` | On |
| Listen to room audio | `room.listen-audio` | On |
| Spectate remotely | `spectator.external-access` | On |
| Use PTZ camera | `camera.use-ptz` | Off |
| Use multiple driver tabs | `session.multiple-driver-tabs` | Off |

## Site access requests

The existing deterrence screen stays in place for denied users. Admins can restore their access from Users or chat.
