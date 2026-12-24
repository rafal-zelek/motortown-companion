import { createApp } from "vue";
const view = new URLSearchParams(location.search).has("launcher")
  ? import("./Launcher.vue")
  : import("./App.vue");
void view.then(({ default: component }) => createApp(component).mount("#app"));
