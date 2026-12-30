import { createApp } from "vue";
const query = new URLSearchParams(location.search);
const view = query.has("market")
  ? import("./market/Market.vue")
  : query.has("launcher")
    ? import("./Launcher.vue")
    : import("./App.vue");
void view.then(({ default: component }) => createApp(component).mount("#app"));
