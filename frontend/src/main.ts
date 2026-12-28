import { createApp } from "vue";
const view =
  import.meta.env.DEV && new URLSearchParams(location.search).has("market")
    ? new URLSearchParams(location.search).has("dispatch")
      ? import("./market/Dispatch.vue")
      : new URLSearchParams(location.search).has("demo")
        ? import("./market/Market.vue")
        : import("./market/Network.vue")
    : new URLSearchParams(location.search).has("launcher")
      ? import("./Launcher.vue")
      : import("./App.vue");
void view.then(({ default: component }) => createApp(component).mount("#app"));
