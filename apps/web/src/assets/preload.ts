import { publicAssetUrl } from "../api/urls.js";

export const INVENTORY_BAG_ART_PATH = "/assets/inventory/battle_worn_leather_inventory_satchel.webp";

let inventoryBagImage: HTMLImageElement | null = null;
let inventoryBagReady: Promise<void> | null = null;

/** Fetch and decode the inventory frame during the application's startup wait. */
export function preloadInventoryBagArt(): Promise<void> {
  if (inventoryBagReady) return inventoryBagReady;

  inventoryBagImage = new Image();
  inventoryBagImage.decoding = "async";
  inventoryBagImage.setAttribute("fetchpriority", "high");

  inventoryBagReady = new Promise((resolve) => {
    const timeout = window.setTimeout(resolve, 8_000);
    const finish = () => {
      window.clearTimeout(timeout);
      resolve();
    };
    inventoryBagImage!.addEventListener("load", () => {
      void inventoryBagImage!.decode().catch(() => undefined).finally(finish);
    }, { once: true });
    // Cosmetic artwork must never prevent login if the request fails.
    inventoryBagImage!.addEventListener("error", finish, { once: true });
  });
  inventoryBagImage.src = publicAssetUrl(INVENTORY_BAG_ART_PATH);

  return inventoryBagReady;
}
