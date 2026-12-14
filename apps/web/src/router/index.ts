import { createRouter, createWebHashHistory, createWebHistory } from "vue-router";
import { useAuthStore } from "../stores/auth.js";
import { preloadInventoryBagArt } from "../assets/preload.js";

const router = createRouter({
  history: import.meta.env.VITE_HASH_ROUTER === "true" ? createWebHashHistory() : createWebHistory(),
  routes: [
    { path: "/", redirect: "/characters" },
    { path: "/login", name: "login", component: () => import("../views/LoginView.vue"), meta: { public: true } },
    {
      path: "/register",
      name: "register",
      component: () => import("../views/RegisterView.vue"),
      meta: { public: true },
    },
    { path: "/characters", name: "characters", component: () => import("../views/CharactersView.vue"), meta: { wide: true } },
    {
      path: "/characters/new",
      name: "character-create",
      component: () => import("../views/CharacterCreateView.vue"),
      meta: { wide: true },
    },
    {
      path: "/characters/:id",
      name: "character-sheet",
      component: () => import("../views/CharacterSheetView.vue"),
      props: true,
    },
    { path: "/compendium", name: "compendium", component: () => import("../views/CompendiumView.vue"), meta: { wide: true } },
    {
      path: "/compendium/:type/:slug",
      name: "compendium-entry",
      component: () => import("../views/CompendiumView.vue"),
      props: (route) => ({ initialType: route.params.type, initialSlug: route.params.slug }),
      meta: { wide: true },
    },
    { path: "/campaigns", name: "campaigns", component: () => import("../views/CampaignsView.vue"), meta: { wide: true } },
    {
      path: "/campaigns/:id",
      name: "campaign-detail",
      component: () => import("../views/CampaignDetailView.vue"),
      props: true,
      meta: { wide: true },
    },
    {
      path: "/campaigns/:campaignId/game",
      name: "game-lobby",
      component: () => import("../views/GameLobbyView.vue"),
      props: true,
    },
    {
      path: "/scenes/:id/play",
      name: "game",
      component: () => import("../views/GameView.vue"),
      props: true,
      meta: { wide: true, workspace: true },
    },
    {
      path: "/settings/asset-libraries",
      name: "settings-asset-libraries",
      component: () => import("../views/settings/AssetLibrariesView.vue"),
      meta: { wide: true },
    },
  ],
});

router.beforeEach(async (to) => {
  const auth = useAuthStore();
  if (!auth.loaded) {
    await Promise.all([auth.fetchMe(), preloadInventoryBagArt()]);
  }
  if (!to.meta.public && !auth.user) {
    return { name: "login", query: { redirect: to.fullPath } };
  }
  if (to.meta.public && auth.user) {
    return { name: "characters" };
  }
});

export default router;
