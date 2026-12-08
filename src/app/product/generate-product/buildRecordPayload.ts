import type { CategorySuggestion } from "@/app/product/action";
import type { SaveGeneratedRecordPayload } from "@/app/product/import-from-pdf/action";
import type { GeneratedProductData } from "./generateProductInfo";

type BuildRecordPayloadParams = {
  answer: GeneratedProductData;
  barcode: string;
  price: number | null;
  categories: CategorySuggestion;
};

const toIntOrNull = (value: unknown): number | null => {
  if (value === null || value === undefined || value === "") return null;

  const num = typeof value === "number" ? value : Number(String(value).replace(",", "."));

  return Number.isFinite(num) ? Math.round(num) : null;
};

const normalizeSpecifications = (value: unknown): { name: string; value: string }[] => {
  if (!Array.isArray(value)) return [];

  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];

    const name = String((item as { name?: unknown }).name ?? "")
      .trim()
      .slice(0, 255);
    const specValue = String((item as { value?: unknown }).value ?? "")
      .trim()
      .slice(0, 255);

    // Бэкенд (SpecificationItem): строки от 3 до 255 символов.
    return name.length >= 3 && specValue.length >= 3 ? [{ name, value: specValue }] : [];
  });
};

const normalizeBarcode = (value: unknown, fallback: string): string => {
  const digits = String(value ?? "").replace(/\D/g, "");

  return /^\d{8,14}$/.test(digits) ? digits : fallback;
};

export const buildRecordPayload = ({
  answer,
  barcode,
  price,
  categories,
}: BuildRecordPayloadParams): SaveGeneratedRecordPayload => ({
  value: barcode,
  price: price === null ? null : Math.round(price),
  name: answer?.name || "",
  description: answer?.description || "",
  code: normalizeBarcode(answer?.code, barcode),
  product_type: answer?.product_type || "",
  brand_name: answer?.brand_name || "",
  country: answer?.country || "",
  equipment: answer?.equipment || "",
  weight: toIntOrNull(answer?.weight),
  height: toIntOrNull(answer?.height),
  length: toIntOrNull(answer?.length),
  width: toIntOrNull(answer?.width),
  seo_title: answer?.seo?.seo_title || "",
  seo_description: answer?.seo?.seo_description || "",
  slug: answer?.seo?.slug || "",
  og_title: answer?.seo?.og_title || "",
  og_description: answer?.seo?.og_description || "",
  og_type: answer?.seo?.og_type || "",
  keywords: answer?.seo?.keywords || "",
  specifications: normalizeSpecifications(answer?.specifications),
  categories,
});
