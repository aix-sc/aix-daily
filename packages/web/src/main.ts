import { createApp } from 'vue'
import './styles/tokens.scss'
import 'vuetify/styles'
import { createVuetify } from 'vuetify'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'
import '@mdi/font/css/materialdesignicons.css'
import App from './App.vue'
import { router } from './router'

const vuetify = createVuetify({
  components,
  directives,
  // Vuetify's own theme only backs components that read a Vuetify color
  // prop (e.g. color="primary"); the app's actual light/dark look is driven
  // by the CSS custom properties in styles/tokens.scss (prefers-color-scheme),
  // which already match this accent. Not wired to switch with the OS theme —
  // same scope as before this change.
  theme: {
    defaultTheme: 'aix',
    themes: {
      aix: { dark: false, colors: { primary: '#b11099' } },
    },
  },
})

createApp(App).use(router).use(vuetify).mount('#app')

