"use client";
import { useRef, useState } from "react";
import { buildRecordPayload } from "@/app/product/generate-product/buildRecordPayload";
import { generateProductData } from "@/app/product/generate-product/generateProductData";
import { getErrorMessage } from "@/shared/helpers/getErrorMessage";
import type { ImportPdfItem } from "@/shared/helpers/parse-catalog";
import { getLLMUnavailable, mergeLLMUnavailable } from "@/shared/llm/generateAnswer";
import { Button } from "@/shared/ui/button-main/Button";
import { notificationAdapter } from "@/stores/notification/adapter";
import {
  addProductAction,
  type CheckImportData,
  type CheckImportStatus,
  checkBarcodeAction,
  saveGeneratedRecordAction,
  suggestCategoryForImportAction,
  uploadAndParsePdfAction,
} from "../../action";
import { ImportTableActions } from "../ImportTableActions/ImportTableActions";
import styles from "./ImportForm.module.css";

const gridColumns = "minmax(200px, 1fr) 120px minmax(120px, 150px) 165px";
const chunkSize = 500;
const barcodePattern = /^\d{8,14}$/;

type ImportRowStatus = CheckImportStatus | "error";

type ImportRow = ImportPdfItem & {
  status: ImportRowStatus;
  error_message: string;
  product_id: number | null;
};

type ImportRowPatch = Partial<Pick<ImportRow, "status" | "error_message" | "product_id">>;

const isValidBarcode = (barcode: string) => barcodePattern.test(barcode);

export const ImportForm = () => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [fileName, setFileName] = useState("");
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [parseLoading, setParseLoading] = useState<boolean>(false);
  const [generateLoading, setGenerateLoading] = useState<boolean>(false);
  const [addLoading, setAddLoading] = useState<boolean>(false);
  const [processMap, setProcessMap] = useState<Record<string, number>>({});

  const updateRow = (id: number, patch: ImportRowPatch) => {
    setRows((prev) => prev.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  };

  const handleFileChange = async () => {
    const file = fileRef.current?.files?.[0];
    if (!file) {
      notificationAdapter.add("Файл не найден", "error");
      return;
    }

    setParseLoading(true);

    try {
      const fileItems = await uploadAndParsePdfAction(file);
      const checked: CheckImportData = {};
      const failedMessages = new Map<number, string>();

      for (let i = 0; i < fileItems.length; i += chunkSize) {
        const chunk = fileItems
          .slice(i, i + chunkSize)
          .filter((item) => isValidBarcode(item.barcode));

        if (chunk.length === 0) continue;

        try {
          const response = await checkBarcodeAction(chunk);

          if (response.status === "success" && response.data) {
            Object.assign(checked, response.data);
          } else {
            const message = getErrorMessage(response.message, "Не удалось проверить штрих-коды");

            for (const item of chunk) {
              failedMessages.set(item.id, message);
            }

            notificationAdapter.add(message, "error");
          }
        } catch (error) {
          const message = getErrorMessage(error, "Не удалось проверить штрих-коды");

          for (const item of chunk) {
            failedMessages.set(item.id, message);
          }

          notificationAdapter.add(message, "error");
        }
      }

      const nextRows = fileItems.map<ImportRow>((item) => {
        const remote = checked[String(item.id)];
        const failedMessage = failedMessages.get(item.id);

        return {
          ...item,
          status: failedMessage ? "error" : (remote?.status ?? "empty"),
          error_message: failedMessage ?? "",
          product_id: remote?.product_id ?? null,
        };
      });

      setRows(nextRows);
      setFileName(file.name);
    } catch (error) {
      notificationAdapter.add(getErrorMessage(error, "Не удалось прочитать PDF"), "error");
    } finally {
      setParseLoading(false);
    }
  };

  const handleGenerate = (id: number) => {
    const row = rows.find((item) => item.id === id);

    if (!row) {
      notificationAdapter.add("Не удалось получить данные о товаре из файла", "error");
      return;
    }

    if (!isValidBarcode(row.barcode)) {
      notificationAdapter.add("Отсутствует или некорректен штрих-код", "error");
      return;
    }

    setProcessMap({ [id]: 1 });

    const generationErrorMessage = "Не удалось сгенерировать описание для данного товара";

    generateProductData(row.name || "", row.barcode)
      .then((response) => {
        const answer = response?.answer;
        const isGeneratedProduct = typeof answer === "object" && answer !== null;

        if (!isGeneratedProduct) {
          throw generationErrorMessage;
        }

        return suggestCategoryForImportAction(
          answer.name || "",
          answer.description || "",
          getLLMUnavailable(),
        ).then((categories) => {
          mergeLLMUnavailable(categories.unavailable);

          return saveGeneratedRecordAction(
            buildRecordPayload({
              answer,
              barcode: row.barcode,
              price: row.price ? Number(Number(row.price).toFixed()) : null,
              categories,
            }),
          ).then((saveResponse) => {
            if (saveResponse.status !== "success") {
              throw "Не удалось сохранить сгенерированные данные для данного товара";
            }

            updateRow(id, { status: "record", error_message: "", product_id: null });
            notificationAdapter.add("Информация о товаре успешно сгенерирована", "success");
          });
        });
      })
      .catch((error) => {
        const message = getErrorMessage(error, generationErrorMessage);

        updateRow(id, { status: "error", error_message: message, product_id: null });
        notificationAdapter.add(message, "error");
      })
      .finally(() => {
        setProcessMap({});
      });
  };

  const handleAdd = async (id: number) => {
    const row = rows.find((item) => item.id === id);

    if (!row) {
      notificationAdapter.add("Не удалось получить данные о товаре из файла", "error");
      return;
    }

    if (!isValidBarcode(row.barcode)) {
      notificationAdapter.add("Отсутствует или некорректен штрих-код", "error");
      return;
    }

    setProcessMap({ [id]: 1 });

    try {
      const response = await addProductAction(row.barcode);

      if (response.status === "success") {
        updateRow(id, {
          status: "completed",
          error_message: "",
          product_id: response.data ? response.data.id : null,
        });
        notificationAdapter.add(response.message, "success");
      } else {
        const message =
          typeof response.message === "string" && response.message.length > 0
            ? response.message
            : "Не удалось создать товар";

        updateRow(id, { status: "record", error_message: message, product_id: null });
        notificationAdapter.add(message, "error");
      }
    } catch (error) {
      const message = getErrorMessage(error, "Не удалось создать товар");

      updateRow(id, { status: "record", error_message: message, product_id: null });
      notificationAdapter.add(message, "error");
    } finally {
      setProcessMap({});
    }
  };

  const handleGenerateAll = async () => {
    setGenerateLoading(true);

    const queue = rows.filter((row) => row.status === "empty" && isValidBarcode(row.barcode));

    for (const row of queue) {
      setProcessMap({ [row.id]: 1 });

      const generationErrorMessage = "Не удалось сгенерировать описание для данного товара";

      try {
        const response = await generateProductData(row.name || "", row.barcode);
        const answer = response?.answer;

        if (typeof answer !== "object" || answer === null) {
          throw generationErrorMessage;
        }

        const categories = await suggestCategoryForImportAction(
          answer.name || "",
          answer.description || "",
          getLLMUnavailable(),
        );

        mergeLLMUnavailable(categories.unavailable);

        const saveResponse = await saveGeneratedRecordAction(
          buildRecordPayload({
            answer,
            barcode: row.barcode,
            price: row.price ? Number(Number(row.price).toFixed()) : null,
            categories,
          }),
        );

        if (saveResponse.status !== "success") {
          throw "Не удалось сохранить сгенерированные данные для данного товара";
        }

        updateRow(row.id, { status: "record", error_message: "", product_id: null });
        notificationAdapter.add("Информация о товаре успешно сгенерирована", "success");
      } catch (error) {
        const message = getErrorMessage(error, generationErrorMessage);

        updateRow(row.id, { status: "error", error_message: message, product_id: null });
        notificationAdapter.add(message, "error");
      } finally {
        setProcessMap({});
      }
    }

    setGenerateLoading(false);
  };

  const handleAddAll = async () => {
    setAddLoading(true);

    const queue = rows.filter((row) => row.status === "record" && isValidBarcode(row.barcode));

    for (const row of queue) {
      setProcessMap({ [row.id]: 1 });

      try {
        const response = await addProductAction(row.barcode);

        if (response.status === "success") {
          updateRow(row.id, {
            status: "completed",
            error_message: "",
            product_id: response.data ? response.data.id : null,
          });
          notificationAdapter.add(response.message, "success");
        } else {
          const message =
            typeof response.message === "string" && response.message.length > 0
              ? response.message
              : "Не удалось создать товар";

          updateRow(row.id, { status: "record", error_message: message, product_id: null });
          notificationAdapter.add(message, "error");
        }
      } catch (error) {
        const message = getErrorMessage(error, "Не удалось создать товар");

        updateRow(row.id, { status: "record", error_message: message, product_id: null });
        notificationAdapter.add(message, "error");
      } finally {
        setProcessMap({});
      }
    }

    setAddLoading(false);
  };

  const getCounts = () => {
    let needGenerate = 0;
    let needAdd = 0;
    let completed = 0;
    let notBarcode = 0;
    let error = 0;

    for (const row of rows) {
      if (!isValidBarcode(row.barcode)) {
        notBarcode++;
        continue;
      }

      if (row.status === "record") {
        needAdd++;
      } else if (row.status === "empty") {
        needGenerate++;
      } else if (row.status === "completed") {
        completed++;
      } else if (row.status === "error") {
        error++;
      }
    }

    return { needGenerate, needAdd, completed, notBarcode, error };
  };

  const counts = getCounts();

  const getIsProcess = (processMap: Record<string, number>) => {
    let hasProcess = false;

    for (const key in processMap) {
      if (processMap[key]) {
        hasProcess = true;
        break;
      }
    }

    return hasProcess;
  };

  const isHasProcess = getIsProcess(processMap);

  return (
    <section className={styles.section}>
      <div className={styles.uploadArea}>
        <label
          className={`${styles.fileLabel} ${parseLoading || isHasProcess ? styles.fileLabelDisabled : ""}`}
        >
          {parseLoading ? (
            <>
              <div className="buttonContentIcon">
                <div className="spinner" />
              </div>
              Формируем PDF…
            </>
          ) : (
            "Выбрать PDF"
          )}
          <input
            ref={fileRef}
            type="file"
            accept=".pdf"
            className={styles.fileInput}
            onChange={handleFileChange}
            disabled={parseLoading || isHasProcess}
          />
        </label>
        {fileName && <span className={styles.fileName}>{fileName}</span>}
      </div>

      {rows.length > 0 && (
        <>
          <div className={styles.massActions}>
            {counts.needGenerate > 0 && (
              <Button
                variantColor="blue"
                size="sm"
                disabled={isHasProcess}
                onClick={handleGenerateAll}
              >
                {generateLoading && (
                  <div className="buttonContentIcon">
                    <div className="spinner" />
                  </div>
                )}
                {generateLoading
                  ? `Генерация (${counts.needGenerate})`
                  : `Сгенерировать все (${counts.needGenerate})`}
              </Button>
            )}

            {counts.needAdd > 0 && (
              <Button size="sm" variantColor="green" disabled={isHasProcess} onClick={handleAddAll}>
                {addLoading && (
                  <div className="buttonContentIcon">
                    <div className="spinner" />
                  </div>
                )}
                {addLoading ? `Добавление (${counts.needAdd})` : `Добавить все (${counts.needAdd})`}
              </Button>
            )}
          </div>
          <span className={styles.stats}>
            {counts.needGenerate} новых позиций · {counts.needAdd} готовых к добавлению{" "}
            {counts.error > 0 ? `· ${counts.error} с ошибкой` : ""}
            {counts.notBarcode > 0 ? ` · ${counts.notBarcode} без штрих-кода` : ""}
            {counts.completed > 0 ? `· ${counts.completed} добавлено` : ""}
          </span>

          <table className={styles.tableOuter}>
            <thead>
              <tr className={styles.headerLine} style={{ gridTemplateColumns: gridColumns }}>
                <th className={styles.headerCell}>Наименование</th>
                <th className={styles.headerCell}>Цена</th>
                <th className={styles.headerCell}>Штрихкод</th>
                <th className={styles.headerCell}></th>
              </tr>
            </thead>
            <tbody className={styles.tableBody}>
              {rows.map((row) => (
                <tr
                  key={row.id}
                  className={styles.dataRow}
                  style={{ gridTemplateColumns: gridColumns }}
                >
                  <td className={styles.dataCell} title={row.name}>
                    <p className={styles.textOverflow}>{row.name}</p>
                    {row.error_message && <p className={styles.errorText}>{row.error_message}</p>}
                  </td>
                  <td className={styles.dataCell}>{row.price}</td>
                  <td className={styles.dataCell}>
                    <span className={styles.barcodeText}>{row.barcode}</span>
                  </td>
                  <td className={styles.dataCell}>
                    <ImportTableActions
                      id={row.id}
                      hasBarcode={isValidBarcode(row.barcode)}
                      isProcess={Object.hasOwn(processMap, row.id)}
                      disabled={isHasProcess}
                      status={row.status}
                      product_id={row.product_id}
                      onGenerate={handleGenerate}
                      onAdd={handleAdd}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
};
