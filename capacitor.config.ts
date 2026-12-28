import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.mattdebacker.shelftotable',
  appName: 'Shelf To Table',
  // The Vite build output; `npm run ios:sync` builds it first.
  webDir: 'dist',
  ios: {
    // Shows past the end of a page scrolled up over the keyboard. The same as --bg in index.css.
    backgroundColor: '#fbf7f0',
  },
}

export default config
