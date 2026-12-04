import { CONFIG_APP } from "../config/config";

export const formattedPhotoSrc = (src: string | undefined) =>
  typeof src === "string"
    ? src.includes("uploads/")
      ? `${CONFIG_APP.BACKEND_URL}${src}`
      : src
    : "/admin/assets/no_image.jpg";
