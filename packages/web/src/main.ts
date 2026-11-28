import { createApp } from 'vue'
import 'vuetify/styles'
import { createVuetify } from 'vuetify'
import '@mdi/font/css/materialdesignicons.css'
import App from './App.vue'
import { router } from './router'

const vuetify = createVuetify()

createApp(App).use(router).use(vuetify).mount('#app')
