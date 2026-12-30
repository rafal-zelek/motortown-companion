import { createApp } from "vue";
const query = new URLSearchParams(location.search);
const view = query.has("market")
  ? import("./market/Market.vue")
  : // Written out, not imported from hosted.ts, so the static build drops the chunk.
    import.meta.env.MODE !== "static" && query.has("launcher")
    ? import("./Launcher.vue")
    : import("./App.vue");
void view.then(({ default: component }) => createApp(component).mount("#app"));
