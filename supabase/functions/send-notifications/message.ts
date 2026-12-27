import type { PushMessage } from '../_shared/push.ts'

/** A notification to push, as claim_unsent_notifications returns it. */
export type UnsentNotification = {
  user_id: string
  /** The invite's id. */
  source_key: string
} & (
  | {
      kind: 'household_invite'
      data: { household_name: string; invited_by: string | null }
    }
  | { kind: 'member_joined'; data: { name: string; household_name: string } }
)

/** The push for an invite or for someone joining: one short line, with the rest in the app. */
export function notificationMessage(notification: UnsentNotification): PushMessage {
  const { kind, data } = notification
  // The same invite makes both kinds, for different people, so its id is enough.
  const common = { url: '/', topic: notification.source_key.replaceAll('-', '') }
  return kind === 'household_invite'
    ? {
        ...common,
        title: `${data.invited_by ?? 'Someone'} invited you to ${data.household_name}`,
        body: 'Tap to answer.',
      }
    : {
        ...common,
        title: `${data.name} joined ${data.household_name}`,
        body: 'You now share a pantry, fridge and freezer.',
      }
}
