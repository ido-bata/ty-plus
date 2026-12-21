/**
 * CEP Modeless HTML entry shim only.
 * Dialog routing, surface resolution, and boot live in `management/dialog/modeless/`.
 */
import "@/management/ae/cep/guards/installUnloadGuard";
import "@/management/ae/cep/guards/installDropGuard";
import '@/management/panel/startup/appearance-boot';

import { bootTyPlusModelessDialog } from "@/management/dialog/modeless/boot";

void bootTyPlusModelessDialog();
