// The delete-account function's contract, shared with the app.

export interface DeleteAccountRequest {
  /** In a shared household, also delete the recipes this person added. */
  alsoRecipes: boolean
  /** From an Apple sign-in sheet finished just now; lets the server end the app's Apple access. */
  appleCode?: string
}

export interface DeleteAccountDone {
  deleted: true
  /** The account used Sign in with Apple, and the app's access is still on their Apple Account. */
  appleAccessLeft: boolean
}

export type DeleteAccountError = 'invalid_request' | 'signed_out' | 'unavailable'
