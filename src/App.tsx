import { platform } from './platform'
import { handleDeepLink } from './platform/handleDeepLink'
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { isAuthRetryableFetchError, type Session } from '@supabase/supabase-js'
import { supabaseAuthClient, type AuthClient } from './auth/authClient'
import { SessionWait } from './auth/SessionWait'
import { SignInScreen } from './auth/SignInScreen'
import { HouseholdData } from './household/HouseholdData'
import { useHouseholdData } from './household/useHouseholdData'
import { HouseholdGate } from './household/HouseholdGate'
import {
  supabaseHouseholdClient,
  type Household,
  type HouseholdClient,
} from '@shelftotable/core/household/householdClient'
import { supabaseAccountClient } from '@shelftotable/core/household/accountClient'
import { DeleteAccountSection } from './household/DeleteAccountSection'
import { StaplesSection } from './household/StaplesSection'
import { HouseholdScreen } from './household/HouseholdScreen'
import { supabaseHouseholdSettingsClient } from '@shelftotable/core/household/householdSettingsClient'
import { supabaseInviteClient } from '@shelftotable/core/household/inviteClient'
import { DigestSettingsSection } from './digest/DigestSettingsSection'
import {
  forgetPhone,
  registerPhone,
  registerPhoneIfWanted,
  silencePhone,
} from './digest/registerPhone'
import { supabaseDigestClient, type DigestClient } from '@shelftotable/core/digest/digestClient'
import { JoinInviteScreen } from './household/JoinInviteScreen'
import {
  capturePendingInvite,
  clearPendingInvite,
  savePendingInvite,
} from './household/pendingInvite'
import { InventoryScreen, type OpenReceipt } from './inventory/InventoryScreen'
import { LocalInventoryStore, type InventoryStore } from '@shelftotable/core/inventory/store'
import { SupabaseInventoryStore } from '@shelftotable/core/inventory/supabaseStore'
import { isSupabaseConfigured, supabase } from './lib/supabase'
import { AddSheet, type AddAction, type AddRequest } from './nav/AddSheet'
import { TabBar, type Tab } from './nav/TabBar'
import { saveUseSoonOpen, urgentRows } from './inventory/pantryView'
import { useUndo } from './ui/useUndo'
import type { Reference, Unit } from '@shelftotable/core/inventory/types'
import { scanReceipt } from '@shelftotable/core/receipts/receiptClient'
import { importRecipeFromLink } from '@shelftotable/core/recipes/importClient'
import { importRecipeFromPhoto } from '@shelftotable/core/recipes/photoClient'
import { supabaseSuggestClient } from '@shelftotable/core/recipes/suggestClient'
import { AiSetting } from './recipes/AiSetting'
import { useRecipeIdeas } from './recipes/useRecipeIdeas'
import type { UnsavedRecipe } from './recipes/RecipeForm'
import { RecipesScreen } from './recipes/RecipesScreen'
import { LocalRecipeStore, type RecipeStore } from '@shelftotable/core/recipes/store'
import { SupabaseRecipeStore } from '@shelftotable/core/recipes/supabaseStore'
import { supabaseNotificationsClient } from '@shelftotable/core/notifications/notificationsClient'
import { NotificationsBell, NotificationsScreen } from './notifications/NotificationsScreen'
import { useNotifications } from './notifications/useNotifications'
import { useDigestTaps, type DigestTaps } from './notifications/useDigestTaps'
import { ShoppingScreen } from './shopping/ShoppingScreen'
import { ErrorMessage } from './ui/ErrorMessage'

/**
 * The signed-in (or browser-only) app: a screen title, the current tab's screen, and the bottom
 * tab bar with its Add sheet. `household` makes the Household tab's content, when there is one,
 * around the AI setting.
 */
function MainScreens({
  subtitle,
  household,
  householdId,
  notifications,
  digestTaps,
}: {
  subtitle?: ReactNode
  household?: (aiSetting: ReactNode) => ReactNode
  /** Set when signed in; new recipe ideas need it. */
  householdId?: string
  /** The bell and its screen, when signed in. */
  notifications?: ReactNode
  /** Tapped daily digests, when signed in. */
  digestTaps?: DigestTaps
}) {
  const { inventory, recipes } = useHouseholdData()
  const [tab, setTab] = useState<Tab>('pantry')
  const [adding, setAdding] = useState(false)
  // The latest Add pick, until the person moves to another tab (so it doesn't reopen on return).
  const [request, setRequest] = useState<AddRequest | null>(null)
  const picks = useRef(0)
  // While there is one, the Recipes tab stays open behind the others, so the form is still there
  // on return.
  const [unsaved, setUnsaved] = useState<UnsavedRecipe | null>(null)
  // Likewise while a recipe is open or a photo is being read, so it is still there after a look at
  // another tab.
  const [recipeOpen, setRecipeOpen] = useState(false)
  // And while a receipt is being read or checked, which would cost another call to get back.
  const [receipt, setReceipt] = useState<OpenReceipt>(null)
  // Bumped to close the open recipe.
  const [listTaps, setListTaps] = useState(0)
  const [search, setSearch] = useState('')
  const [recipeSearch, setRecipeSearch] = useState('')
  const [recipeTags, setRecipeTags] = useState<string[]>([])
  // How far each tab was scrolled when it was left.
  const scrolls = useRef<Partial<Record<Tab, number>>>({})
  const suggest = useMemo(
    () => (client && householdId ? supabaseSuggestClient(client, householdId) : undefined),
    [householdId],
  )
  // Here rather than on the Recipes tab, so ideas are still there after a look at another tab.
  const ideas = useRecipeIdeas(suggest, householdId)
  const closeSheet = useCallback(() => setAdding(false), [])
  const shown: Tab = tab === 'household' && !household ? 'pantry' : tab
  const scrolledTab = useRef(shown)
  useLayoutEffect(() => {
    scrolledTab.current = shown
    document.documentElement.scrollTop = scrolls.current[shown] ?? 0
  }, [shown])
  // A save or a read can finish behind another tab; that tab stays put, and its own scrolls on return.
  const scrollTab = useCallback((tab: Tab, top: number) => {
    if (scrolledTab.current === tab) document.documentElement.scrollTop = top
    else scrolls.current[tab] = top
  }, [])
  const scrollRecipes = useCallback((top: number) => scrollTab('recipes', top), [scrollTab])
  const scrollPantry = useCallback((top: number) => scrollTab('pantry', top), [scrollTab])
  // A failed change is about the tab it was made on.
  const goTo = (next: Tab) => {
    scrolls.current[shown] = document.documentElement.scrollTop
    setTab(next)
    inventory.clearError()
    recipes.clearError()
  }
  const pick = (action: AddAction, home: Tab) => {
    setAdding(false)
    goTo(home)
    // Another form would take the place of the recipe being written. New recipe goes back to a
    // half-filled new one, so it has nothing to ask.
    const replaces =
      action === 'importRecipe' ||
      action === 'importPhoto' ||
      (action === 'recipe' && unsaved !== 'new')
    const question =
      unsaved === 'imported'
        ? 'Discard the imported recipe? It isn’t saved yet.'
        : 'Discard the recipe changes you haven’t saved?'
    if (unsaved && replaces && !window.confirm(question)) return
    if (
      receipt === 'unsaved' &&
      home === 'pantry' &&
      !window.confirm('Discard this receipt? Nothing from it is in the pantry yet.')
    )
      return
    // A form that takes the recipe's place starts at its top.
    if (replaces) scrolls.current[home] = 0
    if (action === 'scanReceipt') scrollTab(home, 0)
    setRequest({ action, id: ++picks.current })
  }
  const select = (next: Tab) => {
    // Tapping Recipes again goes back to the full list, however far the recipe is scrolled.
    if (next === 'recipes' && shown === 'recipes') setListTaps((n) => n + 1)
    goTo(next)
    setRequest(null)
  }
  // Goes up with each tapped digest, which opens Use soon on the Pantry page.
  const [soonTaps, setSoonTaps] = useState(0)
  // Set from a tap until the pantry has loaded again, to say so if there is nothing left to use.
  const [soonCheck, setSoonCheck] = useState<'loading' | 'loaded' | null>(null)
  const { offer, toast } = useUndo()
  const showUseSoon = useEffectEvent(() => {
    // Saved for a pantry that isn't on screen yet; the count opens one that is.
    saveUseSoonOpen(true)
    setSoonTaps((n) => n + 1)
    // Whatever is being filled in stays in front, and Use soon is open on Pantry afterwards.
    // The Recipes tab's forms take over the page rather than opening in a sheet. Only that tab is
    // on the page to be found: the others are unmounted, and it is when it is behind them.
    const recipeForm = shown === 'recipes' && document.querySelector('.item-form')
    if ((shown === 'pantry' && receipt) || recipeForm || isFillingIn()) {
      if (shown !== 'pantry') scrolls.current.pantry = 0
      return
    }
    if (shown === 'pantry') document.documentElement.scrollTop = 0
    else {
      scrolls.current.pantry = 0
      select('pantry')
    }
    // The food may have been used up, here or on another phone, since the digest was sent.
    setSoonCheck('loading')
    void inventory.reload().then(() => setSoonCheck('loaded'))
  })
  useEffect(() => digestTaps?.listen(() => showUseSoon()), [digestTaps])
  if (soonCheck === 'loaded') {
    setSoonCheck(null)
    if (!inventory.error && urgentRows(inventory.batches).length === 0) {
      offer('Nothing needs using soon.')
    }
  }
  return (
    <>
      <header className="screen-header">
        <div>
          <h1>{TITLES[shown]}</h1>
          {/* The Household tab starts with the household's name itself. */}
          {shown !== 'household' && subtitle}
        </div>
        {notifications}
      </header>
      {(shown === 'pantry' || receipt) && (
        <div hidden={shown !== 'pantry'}>
          <InventoryScreen
            request={request}
            openSoon={soonTaps}
            search={search}
            onSearch={setSearch}
            ideas={ideas}
            scanReceipt={readReceipt}
            onReceipt={setReceipt}
            onScrollTo={scrollPantry}
            onOpenAiSetting={() => select('household')}
          />
        </div>
      )}
      {(shown === 'recipes' || unsaved || recipeOpen) && (
        <div hidden={shown !== 'recipes'}>
          <RecipesScreen
            request={request}
            importRecipe={importRecipe}
            importPhoto={importPhoto}
            ideas={ideas}
            onOpenAiSetting={() => select('household')}
            onUnsaved={setUnsaved}
            onRecipeOpen={setRecipeOpen}
            listTaps={listTaps}
            onScrollTo={scrollRecipes}
            search={recipeSearch}
            onSearch={setRecipeSearch}
            tagFilter={recipeTags}
            onTagFilter={setRecipeTags}
          />
        </div>
      )}
      {shown === 'shopping' && <ShoppingScreen request={request} />}
      {shown === 'household' && household?.(<AiSetting ideas={ideas} />)}
      <TabBar
        current={shown}
        tabs={
          household
            ? ['pantry', 'recipes', 'shopping', 'household']
            : ['pantry', 'recipes', 'shopping']
        }
        onSelect={select}
        onAdd={() => setAdding(true)}
      />
      {adding && <AddSheet onPick={pick} onClose={closeSheet} />}
      {toast}
    </>
  )
}

/** Whether a sheet is open, or something is typed that another tab would lose. */
function isFillingIn() {
  // The Notifications screen closes for a tapped digest, so it doesn't count.
  if (document.querySelector('[role="dialog"]:not(.notifications-sheet)')) return true
  const fields = document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    'input:not([type="search"], [type="checkbox"], [type="radio"], [type="date"], [type="file"]), textarea',
  )
  // Screens that are kept behind the others are hidden, and lose nothing.
  return [...fields].some((field) => field.value !== '' && !field.closest('[hidden]'))
}

const client = supabase
/** Recipe import from a link, which needs the Supabase Edge Function. */
const importRecipe = client
  ? (url: string, units: Unit[]) => importRecipeFromLink(client, url, units)
  : undefined
/** Recipe import from a photo, which needs the Supabase Edge Function. */
const importPhoto = client
  ? (photo: string, units: Unit[]) => importRecipeFromPhoto(client, photo, units)
  : undefined
/** Reading a grocery receipt, which needs the Supabase Edge Function. */
const readReceipt = client
  ? (photos: string[], reference: Reference) => scanReceipt(client, photos, reference)
  : undefined

const DELETED = 'Your account is deleted.'
const DELETED_APPLE_LEFT =
  'Your account is deleted. Shelf To Table is still listed on your Apple Account. To remove it, ' +
  'open Settings on your iPhone, tap your name, then Sign in with Apple, choose Shelf To Table ' +
  'and tap Delete.'

/** Whether someone has ever signed in to this account with Apple. */
const usesApple = ({ user }: Session) => {
  const providers: unknown = user.app_metadata?.providers
  return Array.isArray(providers) && providers.includes('apple')
}

const TITLES: Record<Tab, string> = {
  pantry: 'Pantry',
  recipes: 'Recipes',
  shopping: 'Shopping list',
  household: 'Household',
}

export default function App({
  store,
  recipeStore,
}: {
  store?: InventoryStore
  recipeStore?: RecipeStore
}) {
  const [session, setSession] = useState<Session | null>(null)
  // True from leaving the signed-in screens until Supabase has dropped the saved sign-in.
  const signingOut = useRef(false)
  // Set once an account is deleted, for the sign-in screen that follows.
  const [farewell, setFarewell] = useState<string | null>(null)
  // `unreachable` means there is a saved sign-in, but no answer when renewing it.
  const [sessionCheck, setSessionCheck] = useState<'checking' | 'unreachable' | 'done'>('checking')
  const [pendingInvite, setPendingInvite] = useState(capturePendingInvite)
  // Bumped after an invite is handled so HouseholdGate reloads the (possibly new) household.
  const [householdKey, setHouseholdKey] = useState(0)
  const receiveInvite = useCallback((code: string) => {
    savePendingInvite(code)
    setPendingInvite(code)
  }, [])
  const finishInvite = useCallback(() => {
    clearPendingInvite()
    setPendingInvite(null)
    setHouseholdKey((n) => n + 1)
  }, [])

  useEffect(() => {
    if (!supabase || store) return
    // Show the sign-in screen even if the stored session can't be read.
    supabase.auth
      .getSession()
      .then(({ data, error }) => {
        setSession(data.session)
        setSessionCheck(isAuthRetryableFetchError(error) ? 'unreachable' : 'done')
      })
      .catch(() => {
        setSession(null)
        setSessionCheck('done')
      })
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      // Renewing the old sign-in on the way out mustn't bring its screens back.
      if (signingOut.current && event !== 'SIGNED_OUT') return
      setSession(next)
      // Supabase keeps trying in the background, so an answer can still come later.
      if (next || event === 'SIGNED_OUT') setSessionCheck('done')
      if (event === 'SIGNED_IN') setFarewell(null)
    })
    return () => data.subscription.unsubscribe()
  }, [store])

  // The iOS app is opened by sign-in links and invite links; the web never gets any.
  const [linkError, setLinkError] = useState<string | null>(null)
  useEffect(() => {
    if (store) return
    return platform.onOpenUrl((address) => {
      void handleDeepLink(address, supabase?.auth ?? null, receiveInvite)
        .then(setLinkError)
        .catch(() =>
          setLinkError('That sign-in link did not work. Send a new email and try again.'),
        )
    })
  }, [store, receiveInvite])

  const auth = useMemo<AuthClient | null>(
    () => (supabase ? supabaseAuthClient(supabase) : null),
    [],
  )

  const userId = session?.user.id ?? null

  // Rebuilt per signed-in user so signing out and back in as someone else starts clean.
  const households = useMemo<HouseholdClient | null>(
    () => (supabase && userId ? supabaseHouseholdClient(supabase) : null),
    [userId],
  )
  const settings = useMemo(() => (supabase ? supabaseHouseholdSettingsClient(supabase) : null), [])
  const account = useMemo(() => (supabase ? supabaseAccountClient(supabase) : null), [])
  const digest = useMemo(() => (supabase ? supabaseDigestClient(supabase) : null), [])
  useEffect(() => {
    // The digest's settings say what went wrong, so a failure needn't interrupt here.
    if (digest && userId) void registerPhoneIfWanted(digest).catch(() => {})
  }, [digest, userId])
  // However the session ended: signed out here or elsewhere, expired, or the account deleted.
  const signedOut = !store && sessionCheck === 'done' && !userId
  useEffect(() => {
    if (signedOut) void silencePhone()
  }, [signedOut])
  const invites = useMemo(
    () => (supabase && userId ? supabaseInviteClient(supabase) : null),
    [userId],
  )

  const notificationsClient = useMemo(
    () => (supabase && userId ? supabaseNotificationsClient(supabase) : undefined),
    [userId],
  )
  // Here rather than in the tabs, so a tapped push also opens the screen without a household.
  const digestTaps = useDigestTaps()
  const notices = useNotifications(notificationsClient, digestTaps.tap)
  const notifications = (
    <>
      <NotificationsBell unread={notices.unreadCount} onOpen={notices.open} />
      {notices.isOpen && (
        <NotificationsScreen
          {...notices}
          onViewInvite={(code) => {
            notices.close()
            receiveInvite(code)
          }}
          onTurnOnPush={digest ? () => registerPhone(digest) : undefined}
        />
      )}
    </>
  )

  const activeStore = useMemo<InventoryStore | null>(() => {
    if (store) return store
    if (!supabase) return new LocalInventoryStore(platform.storage())
    return userId ? new SupabaseInventoryStore(supabase) : null
  }, [store, userId])

  const activeRecipes = useMemo<RecipeStore | null>(() => {
    if (recipeStore) return recipeStore
    if (store || !supabase) return new LocalRecipeStore(platform.storage())
    return userId ? new SupabaseRecipeStore(supabase) : null
  }, [recipeStore, store, userId])

  /** Pass `phoneOwner` to take this phone off the account too. A deleted account has none left. */
  const signOutHere = async (client: AuthClient, phoneOwner?: DigestClient | null) => {
    // An unanswered invite belongs to this person, not whoever signs in next.
    clearPendingInvite()
    setPendingInvite(null)
    setLinkError(null)
    // Leave now: offline, Supabase can spend 25 seconds renewing an old sign-in before it's removed.
    signingOut.current = true
    setSession(null)
    // Taking the phone off the account needs the saved sign-in, so it comes first.
    if (phoneOwner) await forgetPhone(phoneOwner)
    // It's removed from this device even if the server can't be told, so there's nothing to report.
    await client.signOut().catch(() => {})
    signingOut.current = false
    // Someone may have signed in meanwhile, which the listener skipped.
    const next = (await supabase?.auth.getSession().catch(() => null))?.data.session
    if (!next) return
    setFarewell(null)
    setSession(next)
  }

  const deleteAccount = (household: Household | null) =>
    session &&
    auth &&
    account && (
      <DeleteAccountSection
        client={account}
        userId={session.user.id}
        household={household}
        askApple={usesApple(session) ? platform.askApple : undefined}
        onDeleted={({ appleAccessLeft }) => {
          setFarewell(appleAccessLeft ? DELETED_APPLE_LEFT : DELETED)
          void signOutHere(auth)
        }}
      />
    )

  const signOut = session && auth && (
    <div className="account">
      <span className="meta">{session.user.email}</span>
      <button type="button" onClick={() => void signOutHere(auth, digest)}>
        Sign out
      </button>
    </div>
  )

  return (
    <main className="app">
      {linkError && !session && <ErrorMessage>{linkError}</ErrorMessage>}
      {!isSupabaseConfigured && !store && (
        <p role="status" className="notice">
          Supabase is not configured, so items are saved in this browser only. Copy{' '}
          <code>.env.example</code> to <code>.env.local</code> and fill in your project URL and anon
          key to share them with your household.
        </p>
      )}
      {activeStore && invites && pendingInvite ? (
        <>
          <AppHeader>{signOut}</AppHeader>
          <JoinInviteScreen invites={invites} code={pendingInvite} onDone={finishInvite} />
        </>
      ) : activeStore && households ? (
        <HouseholdGate
          key={householdKey}
          households={households}
          header={
            <AppHeader>
              {signOut}
              {notifications}
            </AppHeader>
          }
          onInviteCode={receiveInvite}
          footer={deleteAccount(null)}
        >
          {(household, refresh) =>
            activeRecipes && (
              <HouseholdData
                // A different household starts on its own items.
                key={household.id}
                store={activeStore}
                recipeStore={activeRecipes}
              >
                <MainScreens
                  householdId={household.id}
                  notifications={notifications}
                  digestTaps={digestTaps}
                  subtitle={<p className="household-name">{household.name}</p>}
                  household={
                    settings && userId
                      ? (aiSetting) => (
                          <HouseholdScreen
                            household={household}
                            userId={userId}
                            client={settings}
                            onLeft={refresh}
                            onRenamed={refresh}
                            onInviteCode={receiveInvite}
                            besideLeave={deleteAccount(household)}
                          >
                            <StaplesSection />
                            {aiSetting}
                            {digest && <DigestSettingsSection client={digest} />}
                            {signOut}
                          </HouseholdScreen>
                        )
                      : undefined
                  }
                />
              </HouseholdData>
            )
          }
        </HouseholdGate>
      ) : activeStore && activeRecipes ? (
        <HouseholdData store={activeStore} recipeStore={activeRecipes}>
          <MainScreens />
        </HouseholdData>
      ) : auth && sessionCheck !== 'done' ? (
        <>
          <AppHeader />
          <SessionWait failed={sessionCheck === 'unreachable'} />
        </>
      ) : auth ? (
        <>
          <AppHeader />
          {farewell && (
            <p role="status" className="notice">
              {farewell}
            </p>
          )}
          <p>Your household pantry, fridge and freezer in one place.</p>
          {pendingInvite && <p className="notice">Sign in to accept your household invite.</p>}
          <SignInScreen auth={auth} />
        </>
      ) : null}
    </main>
  )
}

/** The app name, for screens outside the tabs (sign-in, invites, creating a household). */
function AppHeader({ children }: { children?: ReactNode }) {
  return (
    <header className="app-header">
      <h1>Shelf To Table</h1>
      {children}
    </header>
  )
}
