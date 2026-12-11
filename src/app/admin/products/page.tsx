"use client";

import { useState, useEffect, useRef } from "react";
import {
  Plus,
  Edit,
  Trash2,
  Search,
  Package,
  Upload,
  Download,
  X,
  GripVertical,
  Star,
  AlertCircle,
  CheckCircle,
  FileSpreadsheet,
  Image as ImageIcon,
  Loader2,
  Copy,
  FileWarning,
  Info,
  PackageX,
  PackageCheck,
  RefreshCw,
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import Image from "next/image";
import * as XLSX from "xlsx";
import { FileUpload } from "@/components/admin/FileUpload";
import { MediaPickerModal } from "@/components/admin/MediaPickerModal";
import { uploadFile } from "@/lib/utils/storage";
import {
  getProducts,
  createProduct,
  updateProduct,
  deleteProduct,
  getCategories,
  getProductCategoryMappings,
  assignProductToCategory,
  removeProductFromCategory,
  getProductImages,
  addProductImage,
  updateProductImage,
  deleteProductImage,
  reorderProductImages,
  checkSkusExist,
  bulkUpdateProductSkus,
  type Product,
  type Category,
  type ProductImage,
} from "@/lib/actions/products";
import { type MediaItem, uploadMediaItem } from "@/lib/actions/media";
import { useToast, ToastContainer } from "@/components/ui/Toast";
import { ConfirmationModal } from "@/components/shared";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { AdminPageSkeleton } from "@/components/ui/AdminPageSkeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useAdmin } from "@/lib/hooks/useAdmin";
import { DEFAULT_PRODUCT_IMAGE } from "@/lib/constants/app";
import {
  getMaxPurchasableQuantity,
  getStockLabel,
  getStockStatus,
  isProductSoldOut,
} from "@/lib/utils/availability";
import {
  extractCreateSku,
  extractSkuUpdateRow,
  matchSkuUpdateRow,
  normalizeSku,
  type SkuImportRow,
  type SkuLookupProduct,
  type SkuUpdateMatch,
} from "@/lib/utils/sku-import";

type SkuUpdatePreviewRow = SkuUpdateMatch & {
  rowNumber: number;
  newSku: string | null;
};

function StockBadge({ product }: { product: Product }) {
  const status = getStockStatus(product);
  const label = getStockLabel(product);
  const soldOut = isProductSoldOut(product);

  const className =
    status === "sold_out"
      ? "bg-red-100 text-red-700"
      : status === "low_stock"
        ? "bg-amber-100 text-amber-700"
        : status === "in_stock"
          ? "bg-green-100 text-green-700"
          : "bg-gray-100 text-gray-600";

  const text =
    status === "sold_out"
      ? "Sold Out"
      : status === "untracked"
        ? "Not tracked"
        : label || "In Stock";

  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${className}`}
      title={
        soldOut
          ? "This product is shown as sold out on the storefront"
          : `Available stock: ${getMaxPurchasableQuantity(product) ?? "not tracked"}`
      }
    >
      {text}
    </span>
  );
}

export default function AdminProductsPage() {
  const { isAdmin, isLoading: adminLoading } = useAdmin();
  const { toasts, addToast, removeToast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [productCategories, setProductCategories] = useState<
    Record<string, string[]>
  >({});
  const [isLoading, setIsLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showMediaPicker, setShowMediaPicker] = useState(false);
  const [mediaPickerMode, setMediaPickerMode] = useState<"main" | "gallery">(
    "main",
  );
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [stockFilter, setStockFilter] = useState<
    "all" | "in_stock" | "sold_out"
  >("all");
  const [actionLoading, setActionLoading] = useState<{
    [key: string]: string | null;
  }>({});
  const [isImporting, setIsImporting] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [importPreview, setImportPreview] = useState<any[]>([]);
  const [skippedRows, setSkippedRows] = useState<
    Array<{ row: number; reason: string; data: any }>
  >([]);
  const [importProgress, setImportProgress] = useState({
    current: 0,
    total: 0,
  });
  const [importSummary, setImportSummary] = useState<{
    success: number;
    failed: number;
    details: string[];
  } | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    type: "delete" | null;
    productId?: string;
    productName?: string;
  }>({ type: null });
  const [dependencyErrorModal, setDependencyErrorModal] = useState<{
    isOpen: boolean;
    productName: string;
  }>({ isOpen: false, productName: "" });

  const [productsMissingImages, setProductsMissingImages] = useState<
    Array<{ id: string; name: string; sku: string | null }>
  >([]);
  const [showMassUploadModal, setShowMassUploadModal] = useState(false);
  const [massUploadFiles, setMassUploadFiles] = useState<File[]>([]);
  const [massUploadMatches, setMassUploadMatches] = useState<
    Record<string, File[]>
  >({});
  const [unmatchedFiles, setUnmatchedFiles] = useState<File[]>([]);
  const [isMassUploading, setIsMassUploading] = useState(false);
  const [massUploadProgress, setMassUploadProgress] = useState({
    current: 0,
    total: 0,
  });

  // SKU validation state for import
  const [skuValidation, setSkuValidation] = useState<{
    duplicatesInFile: string[];
    existingInDb: string[];
    missingSkusCount: number;
  }>({ duplicatesInFile: [], existingInDb: [], missingSkusCount: 0 });

  // Bulk SKU update state
  const skuUpdateFileInputRef = useRef<HTMLInputElement>(null);
  const [showSkuUpdateModal, setShowSkuUpdateModal] = useState(false);
  const [skuUpdatePreview, setSkuUpdatePreview] = useState<
    SkuUpdatePreviewRow[]
  >([]);
  const [skuUpdateSkipped, setSkuUpdateSkipped] = useState<
    Array<{ row: number; reason: string }>
  >([]);
  const [skuUpdateValidation, setSkuUpdateValidation] = useState<{
    unmatched: number;
    duplicatesInFile: string[];
    conflicts: string[];
  }>({ unmatched: 0, duplicatesInFile: [], conflicts: [] });
  const [isParsingSkuUpdate, setIsParsingSkuUpdate] = useState(false);
  const [isUpdatingSkus, setIsUpdatingSkus] = useState(false);
  const [skuUpdateSummary, setSkuUpdateSummary] = useState<{
    updated: number;
    failed: number;
    details: string[];
  } | null>(null);

  const [formData, setFormData] = useState({
    name: "",
    sku: "",
    customer_sku: "",
    description: "",
    image_url: "",
    price: 0,
    dealer_price: null as number | null,
    stock_quantity: null as number | null,
    is_sold_out: false,
    categoryIds: [] as string[],
  });

  // Product images state
  const [productImages, setProductImages] = useState<ProductImage[]>([]);
  const [newImages, setNewImages] = useState<
    Array<{ url: string; alt_text: string; is_primary: boolean }>
  >([]);
  const [draggedImageIndex, setDraggedImageIndex] = useState<number | null>(
    null,
  );

  // Fetch products and categories on admin access
  useEffect(() => {
    if (isAdmin) {
      fetchProducts();
      fetchCategories();
    }
  }, [isAdmin]);

  const fetchProducts = async () => {
    setIsLoading(true);
    const result = await getProducts();
    if (result.success && result.data) {
      setProducts(result.data);
      // Fetch product-category associations
      await fetchProductCategories(result.data.map((p) => p.id));
    } else {
      addToast(result.error || "Failed to fetch products", "error");
    }
    setIsLoading(false);
  };

  const fetchCategories = async () => {
    const result = await getCategories();
    if (result.success && result.data) {
      setCategories(result.data);
    }
  };

  const fetchProductCategories = async (productIds: string[]) => {
    const result = await getProductCategoryMappings(productIds);
    if (result.success && result.data) {
      setProductCategories(result.data);
    }
  };

  // Open modal for adding/editing
  const handleOpenModal = async (product?: Product) => {
    if (product) {
      setEditingProduct(product);
      setFormData({
        name: product.name,
        sku: product.sku || "",
        customer_sku: product.customer_sku || "",
        description: product.description || "",
        image_url: product.image_url || "",
        price: product.price,
        dealer_price: product.dealer_price,
        stock_quantity: product.stock_quantity ?? null,
        is_sold_out: product.is_sold_out ?? false,
        categoryIds: productCategories[product.id] || [],
      });

      // Fetch existing product images
      const imagesResult = await getProductImages(product.id);
      if (imagesResult.success && imagesResult.data) {
        setProductImages(imagesResult.data);
      } else {
        setProductImages([]);
      }
    } else {
      setEditingProduct(null);
      setFormData({
        name: "",
        sku: "",
        customer_sku: "",
        description: "",
        image_url: "",
        price: 0,
        dealer_price: null,
        stock_quantity: null,
        is_sold_out: false,
        categoryIds: [],
      });
      setProductImages([]);
    }
    setNewImages([]);
    setShowModal(true);
  };

  // Handle form submission
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const actionKey = editingProduct ? "update" : "create";
    setActionLoading((prev) => ({ ...prev, [actionKey]: actionKey }));

    try {
      if (editingProduct) {
        const result = await updateProduct(editingProduct.id, {
          name: formData.name,
          sku: formData.sku || null,
          customer_sku: formData.customer_sku.trim() || null,
          description: formData.description,
          image_url: formData.image_url,
          price: formData.price,
          dealer_price: formData.dealer_price,
          stock_quantity: formData.stock_quantity,
          is_sold_out: formData.is_sold_out,
        });
        if (result.success) {
          // Update category associations
          await updateProductCategories(
            editingProduct.id,
            formData.categoryIds,
          );

          // Handle product images updates
          await handleProductImagesUpdate(editingProduct.id);

          addToast("Product updated successfully", "success");
          fetchProducts();
          setShowModal(false);
        } else {
          addToast(result.error || "Failed to update product", "error");
        }
      } else {
        const result = await createProduct({
          name: formData.name,
          sku: formData.sku || null,
          customer_sku: formData.customer_sku.trim() || null,
          description: formData.description,
          image_url: formData.image_url,
          price: formData.price,
          dealer_price: formData.dealer_price,
          stock_quantity: formData.stock_quantity,
          is_sold_out: formData.is_sold_out,
        });
        if (result.success && result.data) {
          // Add category associations for new product
          for (const categoryId of formData.categoryIds) {
            await assignProductToCategory(
              result.data.id,
              categoryId,
              formData.categoryIds[0] === categoryId,
            );
          }

          // Add new product images
          await handleProductImagesUpdate(result.data.id);

          addToast("Product created successfully", "success");
          fetchProducts();
          setShowModal(false);
        } else {
          addToast(result.error || "Failed to create product", "error");
        }
      }
    } catch (error) {
      addToast("An unexpected error occurred", "error");
    } finally {
      setActionLoading((prev) => ({ ...prev, [actionKey]: null }));
    }
  };

  // Toggle the manual sold-out override from the product list
  const handleToggleSoldOut = async (product: Product) => {
    const currentlySoldOut = isProductSoldOut(product);

    // Auto sold-out from zero stock cannot be cleared without restocking.
    if (currentlySoldOut && (product.stock_quantity ?? 1) <= 0) {
      addToast(
        "Set the stock quantity above 0 to make this product available again.",
        "error",
        4000,
      );
      handleOpenModal(product);
      return;
    }

    const nextSoldOut = !currentlySoldOut;
    setActionLoading((prev) => ({
      ...prev,
      [`stock-${product.id}`]: "stock",
    }));

    try {
      const result = await updateProduct(product.id, {
        is_sold_out: nextSoldOut,
      });

      if (result.success) {
        setProducts((prev) =>
          prev.map((p) =>
            p.id === product.id ? { ...p, is_sold_out: nextSoldOut } : p,
          ),
        );
        addToast(
          nextSoldOut
            ? `${product.name} marked as sold out`
            : `${product.name} marked as available`,
          "success",
        );
      } else {
        addToast(result.error || "Failed to update availability", "error");
      }
    } catch {
      addToast("Failed to update availability", "error");
    } finally {
      setActionLoading((prev) => ({ ...prev, [`stock-${product.id}`]: null }));
    }
  };

  // Handle product images update
  const handleProductImagesUpdate = async (productId: string) => {
    // Add new images
    for (let i = 0; i < newImages.length; i++) {
      const img = newImages[i];
      await addProductImage({
        product_id: productId,
        image_url: img.url,
        alt_text: img.alt_text,
        is_primary: img.is_primary,
        sort_order: productImages.length + i,
      });
    }
  };

  // Update product categories
  const updateProductCategories = async (
    productId: string,
    newCategoryIds: string[],
  ) => {
    const currentCategoryIds = productCategories[productId] || [];

    // Remove categories that are no longer selected
    for (const categoryId of currentCategoryIds) {
      if (!newCategoryIds.includes(categoryId)) {
        await removeProductFromCategory(productId, categoryId);
      }
    }

    // Add new categories
    for (const categoryId of newCategoryIds) {
      if (!currentCategoryIds.includes(categoryId)) {
        await assignProductToCategory(
          productId,
          categoryId,
          newCategoryIds[0] === categoryId,
        );
      }
    }
  };

  // Add new image to the list
  const handleAddNewImage = (url: string) => {
    setNewImages([...newImages, { url, alt_text: "", is_primary: false }]);
  };

  // Remove new image from the list
  const handleRemoveNewImage = (index: number) => {
    setNewImages(newImages.filter((_, i) => i !== index));
  };

  // Update new image alt text
  const handleUpdateNewImageAlt = (index: number, alt_text: string) => {
    const updated = [...newImages];
    updated[index].alt_text = alt_text;
    setNewImages(updated);
  };

  // Set new image as primary
  const handleSetNewImagePrimary = (index: number) => {
    const updated = newImages.map((img, i) => ({
      ...img,
      is_primary: i === index,
    }));
    setNewImages(updated);
  };

  // Delete existing product image
  const handleDeleteProductImage = async (imageId: string) => {
    const result = await deleteProductImage(imageId);
    if (result.success) {
      setProductImages(productImages.filter((img) => img.id !== imageId));
      addToast("Image deleted successfully", "success");
    } else {
      addToast(result.error || "Failed to delete image", "error");
    }
  };

  // Set existing image as primary
  const handleSetExistingImagePrimary = async (imageId: string) => {
    const result = await updateProductImage(imageId, { is_primary: true });
    if (result.success) {
      setProductImages(
        productImages.map((img) => ({
          ...img,
          is_primary: img.id === imageId,
        })),
      );
      addToast("Primary image updated", "success");
    } else {
      addToast(result.error || "Failed to update image", "error");
    }
  };

  // Update existing image alt text
  const handleUpdateExistingImageAlt = async (
    imageId: string,
    alt_text: string,
  ) => {
    const result = await updateProductImage(imageId, { alt_text });
    if (result.success) {
      setProductImages(
        productImages.map((img) =>
          img.id === imageId ? { ...img, alt_text } : img,
        ),
      );
    }
  };

  // Handle drag and drop for reordering
  const handleDragStart = (index: number) => {
    setDraggedImageIndex(index);
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (draggedImageIndex === null || draggedImageIndex === index) return;

    const reordered = [...productImages];
    const draggedItem = reordered[draggedImageIndex];
    reordered.splice(draggedImageIndex, 1);
    reordered.splice(index, 0, draggedItem);

    setProductImages(reordered);
    setDraggedImageIndex(index);
  };

  const handleDragEnd = async () => {
    if (draggedImageIndex === null) return;

    // Update sort orders in database
    const imageOrders = productImages.map((img, index) => ({
      id: img.id,
      sort_order: index,
    }));

    await reorderProductImages(imageOrders);
    setDraggedImageIndex(null);
  };

  // Handle delete
  const handleDelete = (id: string, name: string) => {
    setConfirmAction({
      type: "delete",
      productId: id,
      productName: name,
    });
  };

  const executeDelete = async () => {
    if (!confirmAction.productId) return;
    setActionLoading((prev) => ({
      ...prev,
      [`delete-${confirmAction.productId}`]: "delete",
    }));

    try {
      const result = await deleteProduct(confirmAction.productId);
      if (result.success) {
        addToast("Product deleted successfully", "success");
        fetchProducts();
        setConfirmAction({ type: null });
      } else {
        // Check if it's a dependency error (linked to orders)
        if (
          result.error?.toLowerCase().includes("referenced") ||
          result.error?.toLowerCase().includes("order")
        ) {
          setDependencyErrorModal({
            isOpen: true,
            productName: confirmAction.productName || "this product",
          });
        } else {
          addToast(result.error || "Failed to delete product", "error");
        }
        setConfirmAction({ type: null });
      }
    } finally {
      setActionLoading((prev) => ({
        ...prev,
        [`delete-${confirmAction.productId}`]: null,
      }));
    }
  };

  // Handle media picker selection
  const handleMediaSelect = (media: MediaItem[]) => {
    if (media.length === 0) return;

    if (mediaPickerMode === "main") {
      setFormData({ ...formData, image_url: media[0].file_url });
    } else {
      // Add to gallery
      const newItems = media.map((item) => ({
        url: item.file_url,
        alt_text: item.alt_text || "",
        is_primary: false,
      }));

      setNewImages((prev) => [...prev, ...newItems]);
    }
  };

  // Validate SKUs in the import preview
  const validateImportSkus = async (data: any[]) => {
    const skusInFile = data
      .map((item) => item.sku)
      .filter((sku): sku is string => !!sku && sku.trim() !== "");

    const missingSkusCount = data.filter(
      (item) => !item.sku || !item.sku.trim(),
    ).length;

    const skuCounts: Record<string, number> = {};
    skusInFile.forEach((sku) => {
      skuCounts[sku] = (skuCounts[sku] || 0) + 1;
    });

    const duplicatesInFile = Object.entries(skuCounts)
      .filter(([, count]) => count > 1)
      .map(([sku]) => sku);

    let existingInDb: string[] = [];
    if (skusInFile.length > 0) {
      const result = await checkSkusExist(skusInFile);
      if (result.success) {
        existingInDb = result.existing;
      }
    }

    setSkuValidation({ duplicatesInFile, existingInDb, missingSkusCount });
  };

  // Update a SKU in the import preview
  const handleUpdatePreviewSku = (index: number, newSku: string) => {
    const updated = [...importPreview];
    updated[index].sku = newSku.toUpperCase().trim() || null;
    setImportPreview(updated);
    validateImportSkus(updated);
  };

  // Auto-generate missing SKUs
  const handleAutoGenerateSkus = () => {
    const updated = importPreview.map((item) => {
      if (!item.sku || !item.sku.trim()) {
        // Simple logic: Product Initials + Random 4-digit number
        const initials = item.name
          .split(" ")
          .map((word: string) => (word[0] || "").toUpperCase())
          .join("")
          .replace(/[^A-Z]/g, "")
          .slice(0, 3);
        const randomSuffix = Math.floor(1000 + Math.random() * 9000);
        return { ...item, sku: `${initials || "PRD"}-${randomSuffix}` };
      }
      return item;
    });
    setImportPreview(updated);
    validateImportSkus(updated);
  };

  // Validate the SKU update preview before allowing the update to run.
  const validateSkuUpdatePreview = async (rows: SkuUpdatePreviewRow[]) => {
    const matched = rows.filter((row) => row.productId && row.newSku);
    const unmatched = rows.length - matched.length;

    const skuCounts: Record<string, number> = {};
    matched.forEach((row) => {
      const sku = row.newSku!;
      skuCounts[sku] = (skuCounts[sku] || 0) + 1;
    });
    const duplicatesInFile = Object.entries(skuCounts)
      .filter(([, count]) => count > 1)
      .map(([sku]) => sku);

    // SKUs already owned by products in this batch are reusable (including
    // swaps), so only flag SKUs belonging to products outside the batch.
    const inBatchSkus = new Set(
      rows
        .map((row) => normalizeSku(row.currentSku))
        .filter((sku): sku is string => sku !== null),
    );
    const candidateSkus = [...new Set(matched.map((row) => row.newSku!))];
    let existingInDb: string[] = [];
    if (candidateSkus.length > 0) {
      const result = await checkSkusExist(candidateSkus);
      if (result.success) existingInDb = result.existing;
    }
    const conflicts = existingInDb.filter((sku) => !inBatchSkus.has(sku));

    setSkuUpdateValidation({ unmatched, duplicatesInFile, conflicts });
  };

  // Parse a spreadsheet of existing products and their new SKU numbers.
  const handleSkuUpdateFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsParsingSkuUpdate(true);
    setSkuUpdateSkipped([]);
    setSkuUpdateSummary(null);
    setSkuUpdateValidation({ unmatched: 0, duplicatesInFile: [], conflicts: [] });

    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const data = evt.target?.result;
        const workbook = XLSX.read(data, { type: "binary" });
        const worksheet = workbook.Sheets[workbook.SheetNames[0]];
        const jsonData = XLSX.utils.sheet_to_json(worksheet) as SkuImportRow[];

        const lookupProducts: SkuLookupProduct[] = products.map((p) => ({
          id: p.id,
          name: p.name,
          sku: p.sku,
        }));
        const skipped: Array<{ row: number; reason: string }> = [];
        const preview: SkuUpdatePreviewRow[] = [];

        jsonData.forEach((row, index) => {
          const source = extractSkuUpdateRow(row, index + 2);
          if (!source.newSku) {
            skipped.push({ row: index + 2, reason: "Missing new SKU" });
            return;
          }
          const match = matchSkuUpdateRow(source, lookupProducts);
          if (match.issue) {
            skipped.push({ row: index + 2, reason: match.issue });
          }
          preview.push({
            ...match,
            rowNumber: index + 2,
            newSku: source.newSku,
          });
        });

        setSkuUpdateSkipped(skipped);
        setSkuUpdatePreview(preview);
        if (preview.length > 0) await validateSkuUpdatePreview(preview);
        setShowSkuUpdateModal(true);
      } catch {
        addToast("Failed to parse SKU update file. Check the format.", "error");
      } finally {
        setIsParsingSkuUpdate(false);
      }
    };
    reader.readAsBinaryString(file);

    if (skuUpdateFileInputRef.current) {
      skuUpdateFileInputRef.current.value = "";
    }
  };

  const handleEditSkuUpdateRow = (index: number, newSku: string) => {
    const updated = [...skuUpdatePreview];
    updated[index].newSku = normalizeSku(newSku);
    setSkuUpdatePreview(updated);
    void validateSkuUpdatePreview(updated);
  };

  const handleRemoveFromSkuUpdatePreview = (index: number) => {
    const updated = skuUpdatePreview.filter((_, i) => i !== index);
    setSkuUpdatePreview(updated);
    void validateSkuUpdatePreview(updated);
  };

  const handleCloseSkuUpdateModal = () => {
    setShowSkuUpdateModal(false);
    setSkuUpdatePreview([]);
    setSkuUpdateSkipped([]);
    setSkuUpdateSummary(null);
    setSkuUpdateValidation({
      unmatched: 0,
      duplicatesInFile: [],
      conflicts: [],
    });
  };

  const handleBulkSkuUpdate = async () => {
    const updates = skuUpdatePreview
      .filter((row) => row.productId && row.newSku)
      .map((row) => ({
        productId: row.productId!,
        newSku: row.newSku,
      }));

    setIsUpdatingSkus(true);
    try {
      const result = await bulkUpdateProductSkus(updates);
      const details = result.results.map((outcome) => {
        const name =
          products.find((p) => p.id === outcome.productId)?.name ??
          outcome.productId;
        const target = updates.find((u) => u.productId === outcome.productId);
        return outcome.success
          ? `✓ ${name}: ${target?.newSku ?? "cleared"}`
          : `✗ ${name}: ${outcome.error || "Failed"}`;
      });
      if (result.error) details.unshift(`✗ ${result.error}`);

      setSkuUpdateSummary({
        updated: result.updated,
        failed: result.failed,
        details,
      });

      if (result.updated > 0) {
        addToast(`Updated SKUs for ${result.updated} product(s)`, "success");
        await fetchProducts();
      }
      if (result.failed > 0) {
        addToast(`Failed to update ${result.failed} product(s)`, "error");
      }
    } catch {
      addToast("Failed to update SKUs", "error");
    } finally {
      setIsUpdatingSkus(false);
    }
  };

  const handleDownloadSkuUpdateTemplate = () => {
    const templateData =
      products.length > 0
        ? products.slice(0, 2).map((p, index) => ({
            id: p.id,
            name: p.name,
            current_sku: p.sku || "",
            new_sku: `NEW-SKU-${index + 1}`,
          }))
        : [
            {
              id: "product-id-from-export",
              name: "Product Name",
              current_sku: "OLD-SKU",
              new_sku: "NEW-SKU",
            },
          ];

    const worksheet = XLSX.utils.json_to_sheet(templateData);
    XLSX.utils.sheet_add_aoa(
      worksheet,
      [
        [
          "Accepted headers: id / product_id, name, current_sku / old_sku / sku, new_sku / sku_number / sku_no",
        ],
      ],
      { origin: "A5" },
    );

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "SKU Updates");
    XLSX.writeFile(workbook, "products_sku_update_template.xlsx");
    addToast("SKU update template downloaded", "success");
  };

  const handleOpenUniversalMassUpload = () => {
    if (products.length === 0) {
      addToast("No products found in catalog to match images with.", "info");
      return;
    }
    setProductsMissingImages(
      products.map((p) => ({ id: p.id, name: p.name, sku: p.sku })),
    );
    setShowMassUploadModal(true);
  };

  // Handle file upload for import
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsParsing(true);
    setSkippedRows([]);
    setImportSummary(null);
    setSkuValidation({
      duplicatesInFile: [],
      existingInDb: [],
      missingSkusCount: 0,
    });

    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const data = evt.target?.result;
        const workbook = XLSX.read(data, { type: "binary" });
        const sheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[sheetName];
        const jsonData = XLSX.utils.sheet_to_json(worksheet);

        const skipped: Array<{ row: number; reason: string; data: any }> = [];

        // Validate and transform data
        const validatedData = jsonData
          .map((row: any, index: number) => {
            const name = row.name || row.Name || row.product_name || "";
            const sku = extractCreateSku(row);
            const price = parseFloat(row.price || row.Price || 0);
            const description = row.description || row.Description || "";
            const image_url = row.image_url || row.Image_URL || row.image || "";
            const categoriesStr =
              row.categories || row.Categories || row.category || "";

            const stockRaw =
              row.stock_quantity ?? row.Stock_Quantity ?? row.stock ?? "";
            const stock_quantity =
              stockRaw === "" || stockRaw === null || stockRaw === undefined
                ? null
                : Math.max(0, parseInt(String(stockRaw), 10) || 0);

            const soldOutRaw =
              row.is_sold_out ?? row.Sold_Out ?? row.sold_out ?? "";
            const is_sold_out = [
              "true",
              "yes",
              "1",
              "sold out",
              "soldout",
            ].includes(String(soldOutRaw).trim().toLowerCase());

            // Check for validation issues
            if (!name.trim()) {
              skipped.push({
                row: index + 2,
                reason: "Missing product name",
                data: row,
              });
              return null;
            }
            if (isNaN(price) || price <= 0) {
              skipped.push({
                row: index + 2,
                reason: "Invalid or missing price",
                data: row,
              });
              return null;
            }

            // Image URL is now optional for bulk import
            // We will allow products without images and prompt for mass upload later

            // Parse and validate categories
            const categoryNames = categoriesStr
              ? categoriesStr
                  .split(",")
                  .map((c: string) => c.trim().toLowerCase())
              : [];

            const matchedCategories = categoryNames.map((catName: string) => {
              const match = categories.find(
                (c) => c.name.toLowerCase() === catName || c.slug === catName,
              );
              return match
                ? { id: match.id, name: match.name, matched: true }
                : { name: catName, matched: false };
            });

            return {
              name,
              sku,
              description,
              image_url,
              price,
              stock_quantity,
              is_sold_out,
              categories: categoriesStr,
              parsedCategories: matchedCategories,
            };
          })
          .filter((item): item is NonNullable<typeof item> => item !== null);

        setSkippedRows(skipped);

        if (validatedData.length === 0) {
          addToast(
            "No valid products found in file. Check the skipped rows for details.",
            "error",
          );
          setIsParsing(false);
          if (skipped.length > 0) {
            setImportPreview([]);
            setShowImportModal(true);
          }
          return;
        }

        // SKU Validation
        await validateImportSkus(validatedData);

        setImportPreview(validatedData);
        setShowImportModal(true);
      } catch (error) {
        addToast("Failed to parse file. Please check the format.", "error");
      } finally {
        setIsParsing(false);
      }
    };
    reader.readAsBinaryString(file);

    // Reset file input
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  // Remove item from import preview
  const handleRemoveFromPreview = (index: number) => {
    setImportPreview((prev) => prev.filter((_, i) => i !== index));
  };

  // Handle bulk import
  const handleBulkImport = async () => {
    setIsImporting(true);
    setActionLoading((prev) => ({ ...prev, import: "import" }));
    setImportProgress({ current: 0, total: importPreview.length });

    const details: string[] = [];
    const missingImages: Array<{
      id: string;
      name: string;
      sku: string | null;
    }> = [];

    try {
      let successCount = 0;
      let failCount = 0;

      for (let i = 0; i < importPreview.length; i++) {
        const productData = importPreview[i];
        setImportProgress({ current: i + 1, total: importPreview.length });

        const result = await createProduct({
          name: productData.name,
          sku: productData.sku || null,
          description: productData.description,
          image_url: productData.image_url,
          price: productData.price,
          stock_quantity: productData.stock_quantity,
          is_sold_out: productData.is_sold_out,
        });
        if (result.success && result.data) {
          // Track if product is missing image
          if (!productData.image_url) {
            missingImages.push({
              id: result.data.id,
              name: productData.name,
              sku: productData.sku || null,
            });
          }

          // Assign categories if provided
          if (productData.categories) {
            const categoryNames = productData.categories
              .split(",")
              .map((c: string) => c.trim().toLowerCase());
            for (const catName of categoryNames) {
              const matchedCategory = categories.find(
                (c) => c.name.toLowerCase() === catName || c.slug === catName,
              );
              if (matchedCategory) {
                await assignProductToCategory(
                  result.data.id,
                  matchedCategory.id,
                );
              }
            }
          }
          successCount++;
          details.push(`✓ ${productData.name}`);
        } else {
          failCount++;
          details.push(
            `✗ ${productData.name}: ${result.error || "Unknown error"}`,
          );
        }
      }

      setImportSummary({ success: successCount, failed: failCount, details });

      if (successCount > 0) {
        addToast(`Successfully imported ${successCount} product(s)`, "success");
        fetchProducts();
      }
      if (failCount > 0) {
        addToast(`Failed to import ${failCount} product(s)`, "error");
      }

      // Don't close modal - show summary instead
      setImportPreview([]);

      // If products are missing images, show prompt for mass upload
      if (missingImages.length > 0) {
        setProductsMissingImages(missingImages);
        // Delay slightly to let the toast show
        setTimeout(() => {
          handleCloseImportModal();
          setShowMassUploadModal(true);
        }, 2000);
      }
    } catch (error) {
      addToast("Failed to import products", "error");
    } finally {
      setIsImporting(false);
      setActionLoading((prev) => ({ ...prev, import: null }));
    }
  };

  // Close import modal and reset state
  const handleCloseImportModal = () => {
    setShowImportModal(false);
    setImportPreview([]);
    setSkippedRows([]);
    setImportSummary(null);
    setImportProgress({ current: 0, total: 0 });
    setSkuValidation({
      duplicatesInFile: [],
      existingInDb: [],
      missingSkusCount: 0,
    });
  };

  // Handle close mass upload modal
  const handleCloseMassUploadModal = () => {
    setShowMassUploadModal(false);
    setProductsMissingImages([]);
    setMassUploadFiles([]);
    setMassUploadMatches({});
    setUnmatchedFiles([]);
    setMassUploadProgress({ current: 0, total: 0 });
  };

  // Copy all SKUs to clipboard
  const handleCopySkus = () => {
    const skus = productsMissingImages
      .map((p) => p.sku)
      .filter((sku): sku is string => !!sku)
      .join("\n");

    if (!skus) {
      addToast("No SKUs to copy", "info");
      return;
    }

    navigator.clipboard.writeText(skus);
    addToast(
      `${productsMissingImages.length} SKUs copied to clipboard`,
      "success",
    );
  };

  // Download SKU list as TXT
  const handleDownloadSkuList = () => {
    const content = productsMissingImages
      .map((p) => `${p.sku || "NO-SKU"} - ${p.name}`)
      .join("\n");

    if (!content) {
      addToast("No products to list", "info");
      return;
    }

    const blob = new Blob([content], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `product_skus_${new Date().toISOString().split("T")[0]}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    addToast("SKU list downloaded", "success");
  };

  // Handle mass image upload
  const handleMassImageFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    setMassUploadFiles(files);
    matchFilesToProducts(files);
  };

  // Handle drag and drop for mass upload
  const handleMassUploadDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();

    const files = Array.from(e.dataTransfer.files).filter((file) =>
      file.type.startsWith("image/"),
    );
    if (files.length === 0) return;

    setMassUploadFiles(files);
    matchFilesToProducts(files);
  };

  const handleMassUploadDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const matchFilesToProducts = (files: File[]) => {
    const matches: Record<string, File[]> = {};
    const assignedFiles = new Set<File>();

    // Sort products by name length (longest first) to prevent shorter names from stealing matches
    // e.g., "Royal Curtain Deluxe" should match before "Royal Curtain" or "Royal"
    const sortedProducts = [...productsMissingImages].sort(
      (a, b) => b.name.length - a.name.length,
    );

    sortedProducts.forEach((product) => {
      // Strategy 1: Match by SKU (Highest Priority)
      let productMatches: File[] = [];

      if (product.sku) {
        const normalizedSku = product.sku
          .toLowerCase()
          .replace(/[^a-z0-9]/g, "");

        const skuMatches = files.filter((file) => {
          if (assignedFiles.has(file)) return false;

          const normalizedFileName = file.name
            .toLowerCase()
            .replace(/[^a-z0-9]/g, "");

          // SKU match must be exact prefix match
          return normalizedFileName.startsWith(normalizedSku);
        });

        if (skuMatches.length > 0) {
          productMatches = skuMatches;
        }
      }

      // Strategy 2: Match by Product Name (Fallback if no SKU matches)
      if (productMatches.length === 0) {
        const normalizedProductName = product.name
          .toLowerCase()
          .replace(/[^a-z0-9]/g, "");

        productMatches = files.filter((file) => {
          if (assignedFiles.has(file)) return false;

          const normalizedFileName = file.name
            .toLowerCase()
            .replace(/[^a-z0-9]/g, "");
          return normalizedFileName.startsWith(normalizedProductName);
        });
      }

      if (productMatches.length > 0) {
        matches[product.id] = productMatches;
        // Mark these files as assigned
        productMatches.forEach((file) => assignedFiles.add(file));
      }
    });

    // Track unmatched files
    const unmatched = files.filter((file) => !assignedFiles.has(file));
    setUnmatchedFiles(unmatched);

    setMassUploadMatches(matches);
  };

  const executeMassUpload = async () => {
    setIsMassUploading(true);
    let totalImages = 0;
    Object.values(massUploadMatches).forEach((files) => {
      totalImages += files.length;
    });
    setMassUploadProgress({ current: 0, total: totalImages });

    let processedCount = 0;
    let successCount = 0;
    let failedCount = 0;

    try {
      for (const [productId, files] of Object.entries(massUploadMatches)) {
        for (let i = 0; i < files.length; i++) {
          const file = files[i];
          const product = productsMissingImages.find((p) => p.id === productId);
          const altText = product
            ? `${product.name}${files.length > 1 ? ` - ${i + 1}` : ""}`
            : file.name.split(".")[0];

          // Use media library upload to register the file
          const uploadResult = await uploadMediaItem(file, {
            bucket: "products",
            folder: "images",
            altText,
            tags: ["product", "mass-upload"],
          });

          if (uploadResult.success && uploadResult.data) {
            const fileUrl = uploadResult.data.file_url;

            // If it's the first image, set as primary product image
            if (i === 0) {
              const pResult = await updateProduct(productId, {
                image_url: fileUrl,
              });
              if (!pResult.success) {
                failedCount++;
              }
            }

            // Add to product gallery
            const gResult = await addProductImage({
              product_id: productId,
              image_url: fileUrl,
              alt_text: altText,
              is_primary: i === 0,
              sort_order: i,
            });

            if (gResult.success) {
              successCount++;
            } else {
              failedCount++;
            }
          }
          processedCount++;
          setMassUploadProgress((prev) => ({
            ...prev,
            current: processedCount,
          }));
        }
      }

      addToast(
        `Successfully uploaded ${successCount} images for ${
          Object.keys(massUploadMatches).length
        } products`,
        "success",
      );
      setShowMassUploadModal(false);
      setProductsMissingImages([]);
      setMassUploadFiles([]);
      setMassUploadMatches({});
      fetchProducts();
    } catch (error) {
      addToast("Failed to complete mass upload", "error");
    } finally {
      setIsMassUploading(false);
    }
  };

  // Export products to Excel
  const handleExportToExcel = () => {
    const exportData = products.map((p) => {
      // Get category names for this product
      const productCatIds = productCategories[p.id] || [];
      const categoryNames = productCatIds
        .map((catId) => categories.find((c) => c.id === catId)?.name)
        .filter(Boolean)
        .join(", ");

      return {
        id: p.id,
        name: p.name,
        sku: p.sku || "",
        description: p.description || "",
        image_url: p.image_url || "",
        price: p.price,
        stock_quantity: p.stock_quantity ?? "",
        sold_out: isProductSoldOut(p) ? "Yes" : "No",
        categories: categoryNames,
        created_at: p.created_at
          ? new Date(p.created_at).toLocaleDateString()
          : "—",
      };
    });

    const worksheet = XLSX.utils.json_to_sheet(exportData);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Products");
    XLSX.writeFile(
      workbook,
      `products_${new Date().toISOString().split("T")[0]}.xlsx`,
    );
    addToast("Products exported successfully", "success");
  };

  // Download template
  const handleDownloadTemplate = () => {
    // Get available category names for the template
    const availableCategories = categories.map((c) => c.name).join(", ");

    const templateData = [
      {
        name: "Sample Product 1",
        sku: "BVC-101",
        description: "Sample product description",
        image_url: "https://example.com/image.jpg",
        price: 1299,
        stock_quantity: 10,
        sold_out: "No",
        categories: "Curtains, Sheers",
      },
      {
        name: "Sample Product 2",
        sku: "BVC-102",
        description: "Another sample description",
        image_url: "https://example.com/image2.jpg",
        price: 2499,
        stock_quantity: 0,
        sold_out: "No",
        categories: "Upholstery",
      },
    ];

    const worksheet = XLSX.utils.json_to_sheet(templateData);

    // Add a note about available categories
    XLSX.utils.sheet_add_aoa(
      worksheet,
      [[`Available categories: ${availableCategories || "None"}`]],
      { origin: "A5" },
    );

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Products");
    XLSX.writeFile(workbook, "products_import_template.xlsx");
    addToast("Template downloaded successfully", "success");
  };

  // Filter products by search query and stock status
  const filteredProducts = products.filter((product) => {
    const matchesSearch =
      product.customer_sku?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      product.sku?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (product.name || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
      (product.description || "")
        .toLowerCase()
        .includes(searchQuery.toLowerCase());

    if (!matchesSearch) return false;
    if (stockFilter === "sold_out") return isProductSoldOut(product);
    if (stockFilter === "in_stock") return !isProductSoldOut(product);
    return true;
  });

  const formatPrice = (price: number | null | undefined) => {
    const amount = typeof price === "number" ? price : 0;
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      minimumFractionDigits: 0,
    }).format(amount);
  };

  const fallbackImage = DEFAULT_PRODUCT_IMAGE;

  // Stats calculations
  const totalProducts = products.length;
  const totalValue = products.reduce((sum, p) => sum + (p.price || 0), 0);
  const averagePrice = totalProducts > 0 ? totalValue / totalProducts : 0;
  const soldOutCount = products.filter(isProductSoldOut).length;

  // Loading check
  if (adminLoading || isLoading) {
    return <AdminPageSkeleton />;
  }

  if (!isAdmin) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <p className="text-gray-500">Access denied</p>
      </div>
    );
  }

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-900 sm:text-2xl lg:text-3xl">
            Products Management
          </h1>
          <p className="mt-1 text-xs text-gray-600 sm:text-sm">
            Manage your product catalog and inventory
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={handleFileUpload}
            className="hidden"
            disabled={isParsing}
          />
          <input
            ref={skuUpdateFileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={handleSkuUpdateFileUpload}
            className="hidden"
            disabled={isParsingSkuUpdate}
          />
          <Button
            onClick={handleDownloadTemplate}
            variant="outline"
            className="flex-1 sm:flex-none"
            title="Download import template"
          >
            <FileSpreadsheet className="mr-2 h-4 w-4" />
            Template
          </Button>
          <Button
            onClick={() => fileInputRef.current?.click()}
            variant="outline"
            disabled={isParsing}
            className="flex-1 border-[#2F2582] text-[#2F2582] hover:bg-[#2F2582]/10 sm:flex-none"
          >
            {isParsing ? (
              <>
                <div className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-[#2F2582] border-t-transparent" />
                Parsing...
              </>
            ) : (
              <>
                <Upload className="mr-2 h-4 w-4" />
                Import
              </>
            )}
          </Button>
          <Button
            onClick={() => skuUpdateFileInputRef.current?.click()}
            variant="outline"
            disabled={isParsingSkuUpdate}
            className="flex-1 border-[#2F2582] text-[#2F2582] hover:bg-[#2F2582]/10 sm:flex-none"
            title="Bulk update internal image-matching codes"
          >
            {isParsingSkuUpdate ? (
              <>
                <div className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-[#2F2582] border-t-transparent" />
                Parsing...
              </>
            ) : (
              <>
                <RefreshCw className="mr-2 h-4 w-4" />
                Update image-matching codes
              </>
            )}
          </Button>
          <Button
            onClick={handleExportToExcel}
            variant="outline"
            disabled={products.length === 0}
            className="flex-1 sm:flex-none"
          >
            <Download className="mr-2 h-4 w-4" />
            Export
          </Button>
          <Button
            onClick={handleOpenUniversalMassUpload}
            variant="outline"
            disabled={products.length === 0}
            className="flex-1 border-[#2F2582] text-[#2F2582] hover:bg-[#2F2582]/10 sm:flex-none"
          >
            <ImageIcon className="mr-2 h-4 w-4" />
            Mass Images
          </Button>
          <Button
            onClick={() => handleOpenModal()}
            className="w-full bg-[#2F2582] hover:bg-[#241c66] sm:w-auto"
          >
            <Plus className="mr-2 h-4 w-4" />
            Add Product
          </Button>
        </div>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-4">
        <div className="rounded-lg border border-gray-200 bg-white p-3 sm:p-4">
          <p className="text-xs font-medium text-gray-600 sm:text-sm">
            Total Products
          </p>
          <p className="mt-1 text-lg font-bold text-gray-900 sm:text-2xl">
            {totalProducts}
          </p>
        </div>
        <div className="rounded-lg border border-gray-200 bg-white p-3 sm:p-4">
          <p className="text-xs font-medium text-gray-600 sm:text-sm">
            Total Value
          </p>
          <p className="mt-1 text-lg font-bold text-green-600 sm:text-2xl">
            {formatPrice(totalValue)}
          </p>
        </div>
        <div className="rounded-lg border border-gray-200 bg-white p-3 sm:p-4">
          <p className="text-xs font-medium text-gray-600 sm:text-sm">
            Avg Price
          </p>
          <p className="mt-1 text-lg font-bold text-[#2F2582] sm:text-2xl">
            {formatPrice(averagePrice)}
          </p>
        </div>
        <div className="rounded-lg border border-gray-200 bg-white p-3 sm:p-4">
          <p className="text-xs font-medium text-gray-600 sm:text-sm">
            Sold Out
          </p>
          <p className="mt-1 text-lg font-bold text-red-600 sm:text-2xl">
            {soldOutCount}
          </p>
        </div>
      </div>

      {/* Search + availability filter */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search products..."
            className="w-full rounded-lg border border-gray-200 py-2.5 pr-4 pl-10 text-sm focus:border-[#2F2582] focus:ring-2 focus:ring-[#2F2582]/20 focus:outline-none"
          />
        </div>
        <div className="flex rounded-lg border border-gray-200 bg-white p-1">
          {(
            [
              { value: "all", label: "All" },
              { value: "in_stock", label: "Available" },
              { value: "sold_out", label: "Sold Out" },
            ] as const
          ).map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => setStockFilter(option.value)}
              className={`flex-1 rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors sm:flex-none ${
                stockFilter === option.value
                  ? "bg-[#2F2582] text-white"
                  : "text-gray-600 hover:bg-gray-100"
              }`}
            >
              {option.label}
              {option.value === "sold_out" && soldOutCount > 0
                ? ` (${soldOutCount})`
                : ""}
            </button>
          ))}
        </div>
      </div>

      {/* Products List */}
      <Card>
        <CardHeader className="px-4 py-3 sm:px-6 sm:py-4">
          <CardTitle className="text-base font-semibold sm:text-lg">
            Products ({filteredProducts.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {filteredProducts.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
              <Package className="h-12 w-12 text-gray-400" />
              <h3 className="mt-4 text-base font-medium text-gray-900 sm:text-lg">
                {searchQuery || stockFilter !== "all"
                  ? "No products found"
                  : "No products yet"}
              </h3>
              <p className="mt-2 text-xs text-gray-500 sm:text-sm">
                {searchQuery || stockFilter !== "all"
                  ? "Try a different filter or search term"
                  : "Get started by creating your first product."}
              </p>
              {!searchQuery && stockFilter === "all" && (
                <Button
                  onClick={() => handleOpenModal()}
                  className="mt-4 bg-[#2F2582] hover:bg-[#251e66]"
                >
                  <Plus className="mr-2 h-4 w-4" />
                  Add Product
                </Button>
              )}
            </div>
          ) : (
            <>
              {/* Mobile Card View */}
              <div className="divide-y divide-gray-100 sm:hidden">
                {filteredProducts.map((product) => (
                  <div key={product.id} className="space-y-3 p-4">
                    <div className="flex items-start gap-3">
                      <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-gray-100">
                        <Image
                          src={product.image_url || fallbackImage}
                          alt={product.name}
                          fill
                          className="object-cover"
                          sizes="64px"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h3 className="truncate font-medium text-gray-900">
                          {product.name}
                        </h3>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2">
                          <p className="text-sm font-semibold text-[#2F2582]">
                            {formatPrice(product.price)}
                          </p>
                          <StockBadge product={product} />
                        </div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {productCategories[product.id]?.length > 0 ? (
                            productCategories[product.id]
                              .slice(0, 2)
                              .map((catId) => {
                                const cat = categories.find(
                                  (c) => c.id === catId,
                                );
                                return cat ? (
                                  <span
                                    key={catId}
                                    className="inline-flex items-center rounded-full bg-purple-100 px-2 py-0.5 text-xs font-medium text-purple-800"
                                  >
                                    {cat.name}
                                  </span>
                                ) : null;
                              })
                          ) : (
                            <span className="text-xs text-gray-400">
                              No category
                            </span>
                          )}
                          {productCategories[product.id]?.length > 2 && (
                            <span className="text-xs text-gray-500">
                              +{productCategories[product.id].length - 2}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {product.description && (
                      <p className="line-clamp-2 text-xs text-gray-500">
                        {product.description}
                      </p>
                    )}

                    <div className="flex gap-2 pt-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleOpenModal(product)}
                        className="h-9 flex-1"
                      >
                        <Edit className="mr-1 h-3 w-3" />
                        Edit
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleDelete(product.id, product.name)}
                        disabled={
                          actionLoading[`delete-${product.id}`] === "delete"
                        }
                        className="h-9 flex-1 border-red-200 text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="mr-1 h-3 w-3" />
                        Delete
                      </Button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Table View */}
              <div className="hidden overflow-x-auto sm:block">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-gray-200 bg-gray-50">
                      <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 uppercase">
                        Product
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 uppercase">
                        Image-matching code
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 uppercase">
                        Category
                      </th>
                      <th className="hidden px-4 py-3 text-left text-xs font-semibold text-gray-600 uppercase lg:table-cell">
                        Description
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 uppercase">
                        Price
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 uppercase">
                        Status
                      </th>
                      <th className="hidden px-4 py-3 text-left text-xs font-semibold text-gray-600 uppercase lg:table-cell">
                        Created
                      </th>
                      <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600 uppercase">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {filteredProducts.map((product) => (
                      <tr key={product.id} className="hover:bg-gray-50">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-gray-100">
                              <Image
                                src={product.image_url || fallbackImage}
                                alt={product.name}
                                fill
                                className="object-cover"
                                sizes="48px"
                              />
                            </div>
                            <div className="max-w-[150px] truncate font-medium text-gray-900">
                              {product.name}
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3 font-mono text-sm text-gray-600">
                          {product.sku || "—"}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1">
                            {productCategories[product.id]?.length > 0 ? (
                              productCategories[product.id].map((catId) => {
                                const cat = categories.find(
                                  (c) => c.id === catId,
                                );
                                return cat ? (
                                  <span
                                    key={catId}
                                    className="inline-flex items-center rounded-full bg-purple-100 px-2 py-0.5 text-xs font-medium text-purple-800"
                                  >
                                    {cat.name}
                                  </span>
                                ) : null;
                              })
                            ) : (
                              <span className="text-xs text-gray-400">
                                No category
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="hidden px-4 py-3 lg:table-cell">
                          <div className="max-w-xs truncate text-sm text-gray-500">
                            {product.description || "—"}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="text-sm font-semibold text-gray-900">
                            {formatPrice(product.price)}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <StockBadge product={product} />
                        </td>
                        <td className="hidden px-4 py-3 text-sm text-gray-500 lg:table-cell">
                          {product.created_at
                            ? new Date(product.created_at).toLocaleDateString()
                            : "—"}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleToggleSoldOut(product)}
                              disabled={
                                actionLoading[`stock-${product.id}`] === "stock"
                              }
                              title={
                                isProductSoldOut(product)
                                  ? "Mark as available"
                                  : "Mark as sold out"
                              }
                              className={`h-8 w-8 p-0 ${
                                isProductSoldOut(product)
                                  ? "text-green-600 hover:text-green-700"
                                  : "text-gray-600 hover:text-amber-600"
                              }`}
                            >
                              {actionLoading[`stock-${product.id}`] ===
                              "stock" ? (
                                <div className="h-4 w-4 animate-spin rounded-full border-2 border-gray-600 border-t-transparent" />
                              ) : isProductSoldOut(product) ? (
                                <PackageCheck className="h-4 w-4" />
                              ) : (
                                <PackageX className="h-4 w-4" />
                              )}
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleOpenModal(product)}
                              className="h-8 w-8 p-0 text-gray-600 hover:text-blue-600"
                            >
                              <Edit className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() =>
                                handleDelete(product.id, product.name)
                              }
                              disabled={
                                actionLoading[`delete-${product.id}`] ===
                                "delete"
                              }
                              className="h-8 w-8 p-0 text-gray-600 hover:text-red-600"
                            >
                              {actionLoading[`delete-${product.id}`] ===
                              "delete" ? (
                                <div className="h-4 w-4 animate-spin rounded-full border-2 border-gray-600 border-t-transparent" />
                              ) : (
                                <Trash2 className="h-4 w-4" />
                              )}
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Add/Edit Product Modal */}
      <AnimatePresence>
        {showModal && (
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4">
            <motion.div
              initial={{ opacity: 0, y: 100 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 100 }}
              className="max-h-[90vh] w-full overflow-y-auto rounded-t-2xl bg-white shadow-2xl sm:max-w-3xl sm:rounded-2xl"
            >
              {/* Modal Header */}
              <div className="sticky top-0 z-10 flex items-center justify-between border-b border-gray-100 bg-white px-4 py-3 sm:px-6 sm:py-4">
                <div>
                  <h2 className="text-lg font-semibold text-gray-900 sm:text-xl">
                    {editingProduct ? "Edit Product" : "Add New Product"}
                  </h2>
                  <p className="mt-0.5 text-xs text-gray-500 sm:text-sm">
                    {editingProduct
                      ? "Update the product details below"
                      : "Fill in the details to create a new product"}
                  </p>
                </div>
                <button
                  onClick={() => setShowModal(false)}
                  className="rounded-full p-2 hover:bg-gray-100"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <form onSubmit={handleSubmit} className="p-4 sm:p-6">
                {/* Two Column Layout */}
                <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-3">
                  {/* Left Column - Main Info */}
                  <div className="space-y-5 lg:col-span-2">
                    {/* Product Name */}
                    <div>
                      <label className="mb-2 block text-sm font-semibold text-gray-700">
                        Product Name <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={formData.name}
                        onChange={(e) =>
                          setFormData({ ...formData, name: e.target.value })
                        }
                        className="w-full rounded-lg border-2 border-gray-200 px-4 py-2.5 transition-colors focus:border-[#2F2582] focus:ring-2 focus:ring-[#2F2582]/20 focus:outline-none"
                        placeholder="Enter product name"
                      />
                    </div>

                    {/* SKU */}
                    <div>
                      <label className="mb-2 block text-sm font-semibold text-gray-700">
                        Image matching code (internal SKU)
                      </label>
                      <input
                        type="text"
                        value={formData.sku}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            sku: e.target.value.toUpperCase(),
                          })
                        }
                        className="w-full rounded-lg border-2 border-gray-200 px-4 py-2.5 font-mono uppercase transition-colors focus:border-[#2F2582] focus:ring-2 focus:ring-[#2F2582]/20 focus:outline-none"
                        placeholder="e.g., BVC-101"
                      />
                      <p className="mt-1.5 text-xs text-gray-500">
                        Unique code for image matching during mass uploads
                      </p>
                    </div>

                    <div>
                      <label htmlFor="customer-sku" className="mb-2 block text-sm font-semibold text-gray-700">
                        Customer SKU
                      </label>
                      <input
                        id="customer-sku"
                        type="text"
                        value={formData.customer_sku}
                        onChange={(e) => setFormData({ ...formData, customer_sku: e.target.value })}
                        placeholder="Ju | SH-02 | 01 | PCS"
                        aria-describedby="customer-sku-help"
                        className="w-full rounded-lg border-2 border-gray-200 px-4 py-2.5 font-mono focus:border-[#2F2582] focus:outline-none"
                      />
                      <p id="customer-sku-help" className="mt-1.5 text-xs text-gray-500">
                        Keywords | Shade No. | Design No. | Unit (PCS or MTRS). Shown under the product in the Shop.
                      </p>
                    </div>

                    {/* Description */}
                    <div>
                      <label className="mb-2 block text-sm font-semibold text-gray-700">
                        Description
                      </label>
                      <textarea
                        value={formData.description}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            description: e.target.value,
                          })
                        }
                        rows={4}
                        className="w-full resize-none rounded-lg border-2 border-gray-200 px-4 py-2.5 transition-colors focus:border-[#2F2582] focus:ring-2 focus:ring-[#2F2582]/20 focus:outline-none"
                        placeholder="Enter product description"
                      />
                    </div>

                    {/* Price and Image URL Row */}
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                      <div>
                        <label className="mb-2 block text-sm font-semibold text-gray-700">
                          Price (₹ INR) <span className="text-red-500">*</span>
                        </label>
                        <div className="relative">
                          <span className="absolute top-1/2 left-4 -translate-y-1/2 font-medium text-gray-500">
                            ₹
                          </span>
                          <input
                            type="number"
                            required
                            min="0"
                            step="0.01"
                            value={formData.price}
                            onChange={(e) =>
                              setFormData({
                                ...formData,
                                price: parseFloat(e.target.value) || 0,
                              })
                            }
                            className="w-full rounded-lg border-2 border-gray-200 py-2.5 pr-4 pl-8 transition-colors focus:border-[#2F2582] focus:ring-2 focus:ring-[#2F2582]/20 focus:outline-none"
                            placeholder="0.00"
                          />
                        </div>
                      </div>

                      {/* Dealer Price */}
                      <div>
                        <label className="mb-2 block text-sm font-semibold text-gray-700">
                          Dealer Price (₹)
                          <span className="ml-1 text-xs font-normal text-gray-500">
                            Optional
                          </span>
                        </label>
                        <div className="relative">
                          <span className="absolute top-1/2 left-4 -translate-y-1/2 font-medium text-gray-500">
                            ₹
                          </span>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={formData.dealer_price ?? ""}
                            onChange={(e) =>
                              setFormData({
                                ...formData,
                                dealer_price: e.target.value
                                  ? parseFloat(e.target.value)
                                  : null,
                              })
                            }
                            className="w-full rounded-lg border-2 border-gray-200 py-2.5 pr-4 pl-8 transition-colors focus:border-[#2F2582] focus:ring-2 focus:ring-[#2F2582]/20 focus:outline-none"
                            placeholder="B2B price"
                          />
                        </div>
                        {formData.dealer_price !== null &&
                          formData.dealer_price > 0 &&
                          formData.price > 0 && (
                            <p className="mt-1 text-xs text-green-600">
                              {Math.round(
                                ((formData.price - formData.dealer_price) /
                                  formData.price) *
                                  100,
                              )}
                              % off for dealers
                            </p>
                          )}
                      </div>

                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <label className="block text-sm font-semibold text-gray-700">
                            Product Image
                          </label>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setMediaPickerMode("main");
                              setShowMediaPicker(true);
                            }}
                            className="h-8 border-[#2F2582] text-xs text-[#2F2582] hover:bg-[#2F2582]/10"
                          >
                            <ImageIcon className="mr-1.5 h-3 w-3" />
                            Choose from Library
                          </Button>
                        </div>
                        <FileUpload
                          label=""
                          accept="image/*"
                          bucket="products"
                          folder="images"
                          currentUrl={formData.image_url}
                          onUploadComplete={(url) =>
                            setFormData({ ...formData, image_url: url })
                          }
                          onRemove={() =>
                            setFormData({ ...formData, image_url: "" })
                          }
                          maxSizeMB={5}
                          allowedTypes={[
                            "image/jpeg",
                            "image/png",
                            "image/webp",
                            "image/jpg",
                          ]}
                          previewType="image"
                          registerWithMediaLibrary={true}
                          mediaLibraryTags={["product", "main-image"]}
                        />

                        {/* Manual URL input as alternative */}
                        {!formData.image_url && (
                          <div>
                            <label className="mb-2 block text-xs font-medium text-gray-600">
                              Or enter Image URL manually
                            </label>
                            <input
                              type="url"
                              value={formData.image_url}
                              onChange={(e) =>
                                setFormData({
                                  ...formData,
                                  image_url: e.target.value,
                                })
                              }
                              className="w-full rounded-lg border-2 border-gray-200 px-3 py-2 text-sm transition-colors focus:border-[#2F2582] focus:ring-2 focus:ring-[#2F2582]/20 focus:outline-none"
                              placeholder="https://example.com/image.jpg"
                            />
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Inventory / Availability */}
                    <div className="rounded-lg border-2 border-gray-200 p-4">
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <div>
                          <label className="mb-2 block text-sm font-semibold text-gray-700">
                            Stock Quantity
                            <span className="ml-1 text-xs font-normal text-gray-500">
                              Optional
                            </span>
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={formData.stock_quantity ?? ""}
                            onChange={(e) =>
                              setFormData({
                                ...formData,
                                stock_quantity:
                                  e.target.value === ""
                                    ? null
                                    : Math.max(
                                        0,
                                        parseInt(e.target.value, 10) || 0,
                                      ),
                              })
                            }
                            className="w-full rounded-lg border-2 border-gray-200 px-4 py-2.5 transition-colors focus:border-[#2F2582] focus:ring-2 focus:ring-[#2F2582]/20 focus:outline-none"
                            placeholder="Leave blank to not track stock"
                          />
                          <p className="mt-1 text-xs text-gray-500">
                            Leave blank to keep the product always available.
                            Setting it to 0 marks it sold out automatically.
                          </p>
                        </div>

                        <div>
                          <label className="mb-2 block text-sm font-semibold text-gray-700">
                            Availability
                          </label>
                          <label
                            className={`flex cursor-pointer items-center justify-between rounded-lg border-2 px-4 py-3 transition-colors ${
                              formData.is_sold_out
                                ? "border-red-300 bg-red-50"
                                : "border-gray-200 hover:bg-gray-50"
                            }`}
                          >
                            <div>
                              <p className="text-sm font-semibold text-gray-900">
                                Mark as Sold Out
                              </p>
                              <p className="mt-0.5 text-xs text-gray-500">
                                Overrides the stock quantity. The product stays
                                visible with a sold-out badge.
                              </p>
                            </div>
                            <input
                              type="checkbox"
                              checked={formData.is_sold_out}
                              onChange={(e) =>
                                setFormData({
                                  ...formData,
                                  is_sold_out: e.target.checked,
                                })
                              }
                              className="h-5 w-5 rounded border-gray-300 text-[#2F2582] focus:ring-[#2F2582]"
                            />
                          </label>
                          {!formData.is_sold_out &&
                            formData.stock_quantity !== null &&
                            formData.stock_quantity <= 0 && (
                              <p className="mt-1 text-xs font-medium text-red-600">
                                Stock is 0, so this product will show as sold
                                out.
                              </p>
                            )}
                        </div>
                      </div>
                    </div>

                    {/* Categories */}
                    <div>
                      <label className="mb-2 block text-sm font-semibold text-gray-700">
                        Categories
                      </label>
                      <div className="rounded-lg border-2 border-gray-200 p-4">
                        {categories.length === 0 ? (
                          <p className="py-2 text-center text-sm text-gray-500">
                            No categories available
                          </p>
                        ) : (
                          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                            {categories.map((category) => {
                              const isSelected = formData.categoryIds.includes(
                                category.id,
                              );
                              return (
                                <label
                                  key={category.id}
                                  className={`flex cursor-pointer items-center gap-2 rounded-lg border-2 p-3 transition-all ${
                                    isSelected
                                      ? "border-[#2F2582] bg-[#2F2582]/5"
                                      : "border-gray-200 hover:border-gray-300 hover:bg-gray-50"
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={isSelected}
                                    onChange={(e) => {
                                      if (e.target.checked) {
                                        setFormData({
                                          ...formData,
                                          categoryIds: [
                                            ...formData.categoryIds,
                                            category.id,
                                          ],
                                        });
                                      } else {
                                        setFormData({
                                          ...formData,
                                          categoryIds:
                                            formData.categoryIds.filter(
                                              (id) => id !== category.id,
                                            ),
                                        });
                                      }
                                    }}
                                    className="h-4 w-4 rounded border-gray-300 text-[#2F2582] focus:ring-[#2F2582]"
                                  />
                                  <span
                                    className={`text-sm ${isSelected ? "font-medium text-[#2F2582]" : "text-gray-700"}`}
                                  >
                                    {category.name}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        )}
                        {formData.categoryIds.length > 0 && (
                          <p className="mt-3 text-xs font-medium text-[#2F2582]">
                            {formData.categoryIds.length} category(ies) selected
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Product Images Gallery */}
                    <div className="border-t border-gray-200 pt-5">
                      <div className="mb-3 flex items-center justify-between">
                        <label className="block text-sm font-semibold text-gray-700">
                          Product Images Gallery
                        </label>
                        <span className="text-xs text-gray-500">
                          {productImages.length + newImages.length} image(s)
                        </span>
                      </div>

                      {/* Existing Images */}
                      {productImages.length > 0 && (
                        <div className="mb-4">
                          <p className="mb-2 text-xs font-medium text-gray-600">
                            Existing Images
                          </p>
                          <div className="space-y-3">
                            {productImages.map((img, index) => (
                              <div
                                key={img.id}
                                draggable
                                onDragStart={() => handleDragStart(index)}
                                onDragOver={(e) => handleDragOver(e, index)}
                                onDragEnd={handleDragEnd}
                                className="flex cursor-move items-start gap-3 rounded-lg border-2 border-gray-200 bg-white p-3 transition-colors hover:border-[#2F2582]"
                              >
                                <GripVertical className="mt-1 h-5 w-5 shrink-0 text-gray-400" />
                                <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-gray-100">
                                  <Image
                                    src={img.image_url}
                                    alt={img.alt_text || "Product image"}
                                    fill
                                    className="object-cover"
                                    sizes="64px"
                                  />
                                </div>
                                <div className="min-w-0 flex-1 space-y-2">
                                  <input
                                    type="text"
                                    value={img.alt_text || ""}
                                    onChange={(e) =>
                                      handleUpdateExistingImageAlt(
                                        img.id,
                                        e.target.value,
                                      )
                                    }
                                    placeholder="Alt text (optional)"
                                    className="w-full rounded border border-gray-200 px-2 py-1 text-sm focus:border-[#2F2582] focus:outline-none"
                                  />
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleSetExistingImagePrimary(img.id)
                                      }
                                      className={`flex items-center gap-1 text-xs ${
                                        img.is_primary
                                          ? "font-semibold text-yellow-600"
                                          : "text-gray-500 hover:text-yellow-600"
                                      }`}
                                    >
                                      <Star
                                        className={`h-3 w-3 ${img.is_primary ? "fill-yellow-600" : ""}`}
                                      />
                                      {img.is_primary
                                        ? "Primary"
                                        : "Set as primary"}
                                    </button>
                                  </div>
                                </div>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() =>
                                    handleDeleteProductImage(img.id)
                                  }
                                  className="shrink-0 text-red-600 hover:bg-red-50 hover:text-red-700"
                                >
                                  <X className="h-4 w-4" />
                                </Button>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* New Images */}
                      {newImages.length > 0 && (
                        <div className="mb-4">
                          <p className="mb-2 text-xs font-medium text-gray-600">
                            New Images (will be added on save)
                          </p>
                          <div className="space-y-3">
                            {newImages.map((img, index) => (
                              <div
                                key={index}
                                className="flex items-start gap-3 rounded-lg border-2 border-green-200 bg-green-50 p-3"
                              >
                                <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-gray-100">
                                  <Image
                                    src={img.url}
                                    alt={img.alt_text || "New product image"}
                                    fill
                                    className="object-cover"
                                    sizes="64px"
                                  />
                                </div>
                                <div className="min-w-0 flex-1 space-y-2">
                                  <input
                                    type="text"
                                    value={img.alt_text}
                                    onChange={(e) =>
                                      handleUpdateNewImageAlt(
                                        index,
                                        e.target.value,
                                      )
                                    }
                                    placeholder="Alt text (optional)"
                                    className="w-full rounded border border-gray-200 px-2 py-1 text-sm focus:border-[#2F2582] focus:outline-none"
                                  />
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleSetNewImagePrimary(index)
                                      }
                                      className={`flex items-center gap-1 text-xs ${
                                        img.is_primary
                                          ? "font-semibold text-yellow-600"
                                          : "text-gray-500 hover:text-yellow-600"
                                      }`}
                                    >
                                      <Star
                                        className={`h-3 w-3 ${img.is_primary ? "fill-yellow-600" : ""}`}
                                      />
                                      {img.is_primary
                                        ? "Primary"
                                        : "Set as primary"}
                                    </button>
                                  </div>
                                </div>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => handleRemoveNewImage(index)}
                                  className="shrink-0 text-red-600 hover:bg-red-50 hover:text-red-700"
                                >
                                  <X className="h-4 w-4" />
                                </Button>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Add New Image */}
                      <div className="rounded-lg border-2 border-dashed border-gray-300 bg-gray-50 p-4">
                        <div className="mb-2 flex items-center justify-between">
                          <label className="block text-sm font-semibold text-gray-700">
                            Add Product Images
                          </label>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setMediaPickerMode("gallery");
                              setShowMediaPicker(true);
                            }}
                            className="h-8 border-[#2F2582] text-xs text-[#2F2582] hover:bg-[#2F2582]/10"
                          >
                            <ImageIcon className="mr-1.5 h-3 w-3" />
                            Choose from Library
                          </Button>
                        </div>
                        <FileUpload
                          label=""
                          accept="image/*"
                          bucket="products"
                          folder="gallery"
                          currentUrl=""
                          onUploadComplete={handleAddNewImage}
                          maxSizeMB={5}
                          allowedTypes={[
                            "image/jpeg",
                            "image/png",
                            "image/webp",
                            "image/jpg",
                          ]}
                          previewType="image"
                        />
                        <p className="mt-2 text-xs text-gray-500">
                          Upload multiple images to create a gallery. Drag to
                          reorder existing images.
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Right Column - Image Preview */}
                  <div className="lg:col-span-1">
                    <label className="mb-2 block text-sm font-semibold text-gray-700">
                      Image Preview
                    </label>
                    <div className="rounded-lg border-2 border-dashed border-gray-200 bg-gray-50 p-4">
                      {formData.image_url ? (
                        <div className="relative aspect-square w-full overflow-hidden rounded-lg border-2 border-gray-200 bg-white">
                          <Image
                            src={formData.image_url}
                            alt="Preview"
                            fill
                            className="object-cover"
                          />
                        </div>
                      ) : (
                        <div className="flex aspect-square w-full flex-col items-center justify-center rounded-lg bg-gray-100 text-gray-400">
                          <Package className="mb-2 h-12 w-12" />
                          <span className="text-sm">No image</span>
                        </div>
                      )}
                      <p className="mt-3 text-center text-xs text-gray-500">
                        Enter an image URL to see preview
                      </p>
                    </div>

                    {/* Quick Stats for Edit Mode */}
                    {editingProduct && (
                      <div className="mt-4 rounded-lg bg-gray-50 p-4">
                        <h4 className="mb-2 text-sm font-semibold text-gray-700">
                          Product Info
                        </h4>
                        <div className="space-y-2 text-xs text-gray-500">
                          <p>
                            Created:{" "}
                            {new Date(
                              editingProduct.created_at,
                            ).toLocaleDateString()}
                          </p>
                          <p>ID: {editingProduct.id.slice(0, 8)}...</p>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Action Buttons */}
                <div className="mt-4 flex flex-col-reverse gap-3 border-t border-gray-100 pt-4 sm:mt-6 sm:flex-row sm:pt-6">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setShowModal(false)}
                    disabled={
                      actionLoading.update === "update" ||
                      actionLoading.create === "create"
                    }
                    className="w-full sm:flex-1"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    disabled={
                      actionLoading.update === "update" ||
                      actionLoading.create === "create"
                    }
                    className="w-full bg-[#2F2582] hover:bg-[#241c66] sm:flex-1"
                  >
                    {actionLoading.update === "update" ||
                    actionLoading.create === "create"
                      ? "Saving..."
                      : editingProduct
                        ? "Update Product"
                        : "Create Product"}
                  </Button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Mass Image Upload Modal */}
      <AnimatePresence>
        {showMassUploadModal && (
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4">
            <motion.div
              initial={{ opacity: 0, y: 100 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 100 }}
              className="max-h-[90vh] w-full overflow-y-auto rounded-t-2xl bg-white shadow-2xl sm:max-w-2xl sm:rounded-2xl"
            >
              <div className="sticky top-0 z-10 flex items-center justify-between border-b border-gray-100 bg-white px-4 py-3 sm:px-6 sm:py-4">
                <div>
                  <h2 className="text-lg font-semibold text-gray-900 sm:text-xl">
                    Product Image Matching
                  </h2>
                  <p className="mt-0.5 text-xs text-gray-500 sm:text-sm">
                    Upload images to match with {productsMissingImages.length}{" "}
                    products in your catalog
                  </p>
                </div>
                <button
                  onClick={handleCloseMassUploadModal}
                  className="rounded-full p-2 hover:bg-gray-100"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="space-y-6 p-4 sm:p-6">
                <div className="rounded-lg bg-blue-50 p-4 text-xs text-blue-800 sm:text-sm">
                  <p className="font-medium">How this works:</p>
                  <ul className="mt-2 list-disc space-y-1 pl-4">
                    <li>
                      <strong>Method 1 (Best):</strong> Name images with product
                      SKU (e.g. &quot;BVC-101.jpg&quot;)
                    </li>
                    <li>
                      <strong>Method 2:</strong> Name images with product name
                      (e.g. &quot;Blue Velvet.jpg&quot;)
                    </li>
                    <li>
                      Select all images at once - system will match them
                      automatically
                    </li>
                  </ul>
                </div>

                {/* SKU Helper Section */}
                <div className="rounded-lg border border-gray-200 bg-white shadow-sm">
                  <div className="flex flex-col gap-3 border-b border-gray-100 bg-gray-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <h3 className="text-sm font-semibold text-gray-900">
                      Target Product List
                    </h3>
                    <div className="flex gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={handleCopySkus}
                        className="h-8 flex-1 px-3 text-[10px] sm:flex-none sm:text-xs"
                      >
                        <Copy className="mr-1.5 h-3 w-3 sm:h-3.5 sm:w-3.5" />
                        Copy SKUs
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={handleDownloadSkuList}
                        className="h-8 flex-1 px-3 text-[10px] sm:flex-none sm:text-xs"
                      >
                        <Download className="mr-1.5 h-3 w-3 sm:h-3.5 sm:w-3.5" />
                        Download List
                      </Button>
                    </div>
                  </div>
                  <div className="max-h-48 overflow-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="sticky top-0 z-10 bg-white text-[10px] font-semibold text-gray-500 uppercase sm:text-xs">
                        <tr className="border-b border-gray-100">
                          <th className="px-4 py-2">Product Name</th>
                          <th className="px-4 py-2">SKU</th>
                          <th className="px-4 py-2 text-right">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-50">
                        {productsMissingImages.map((product) => {
                          const isMatched = !!massUploadMatches[product.id];
                          return (
                            <tr key={product.id} className="hover:bg-gray-50">
                              <td className="px-4 py-2 text-xs font-medium text-gray-700 sm:text-sm">
                                {product.name}
                              </td>
                              <td className="px-4 py-2 font-mono text-[10px] text-gray-600 sm:text-xs">
                                {product.sku || "—"}
                              </td>
                              <td className="px-4 py-2 text-right text-[10px] sm:text-xs">
                                {isMatched ? (
                                  <span className="inline-flex items-center text-green-600">
                                    <CheckCircle className="mr-1 h-3 w-3" />
                                    <span className="hidden sm:inline">
                                      Matched (
                                      {massUploadMatches[product.id].length})
                                    </span>
                                    <span className="sm:hidden">
                                      {massUploadMatches[product.id].length}
                                    </span>
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center text-gray-400">
                                    <AlertCircle className="mr-1 h-3 w-3" />
                                    No images
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="space-y-4">
                  <div
                    className="flex justify-center rounded-lg border-2 border-dashed border-gray-300 px-4 py-6 transition-colors hover:border-[#2F2582] sm:px-6 sm:py-8"
                    onDrop={handleMassUploadDrop}
                    onDragOver={handleMassUploadDragOver}
                  >
                    <div className="text-center">
                      <ImageIcon className="mx-auto h-8 w-8 text-gray-300 sm:h-10 sm:w-10" />
                      <div className="mt-4 flex text-sm leading-6 text-gray-600">
                        <label
                          htmlFor="mass-file-upload"
                          className="relative cursor-pointer rounded-md bg-white font-semibold text-[#2F2582] focus-within:ring-2 focus-within:ring-[#2F2582] focus-within:ring-offset-2 focus-within:outline-none hover:text-[#241c66]"
                        >
                          <span>Upload files</span>
                          <input
                            id="mass-file-upload"
                            name="mass-file-upload"
                            type="file"
                            multiple
                            accept="image/*"
                            className="sr-only"
                            onChange={handleMassImageFiles}
                          />
                        </label>
                        <p className="pl-1">or drag and drop</p>
                      </div>
                      <p className="text-[10px] leading-5 text-gray-600 sm:text-xs">
                        PNG, JPG, WEBP up to 10MB
                      </p>
                    </div>
                  </div>

                  {massUploadFiles.length > 0 && (
                    <div className="space-y-3">
                      {/* Matched Summary */}
                      <div className="flex flex-col gap-2 rounded-lg bg-green-50 px-4 py-3 text-xs font-medium text-green-800 sm:flex-row sm:items-center sm:justify-between sm:text-sm">
                        <div className="flex items-center gap-2">
                          <CheckCircle className="h-4 w-4" />
                          Matched {
                            Object.keys(massUploadMatches).length
                          } of {productsMissingImages.length} products
                        </div>
                        <div>
                          {Object.values(massUploadMatches).flat().length}{" "}
                          images selected
                        </div>
                      </div>

                      {/* Unmatched Files Warning */}
                      {unmatchedFiles.length > 0 && (
                        <div className="rounded-lg border border-red-100 bg-red-50 p-3">
                          <div className="flex items-center gap-2 text-xs font-semibold text-red-800 sm:text-sm">
                            <FileWarning className="h-4 w-4" />
                            {unmatchedFiles.length} files could not be matched
                          </div>
                          <div className="mt-2 max-h-24 overflow-auto text-[10px] text-red-600 sm:text-xs">
                            <ul className="list-inside list-disc space-y-0.5">
                              {unmatchedFiles.map((file, i) => (
                                <li key={i} className="truncate">
                                  &quot;{file.name}&quot;
                                </li>
                              ))}
                            </ul>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="sticky bottom-0 flex flex-col-reverse gap-3 border-t border-gray-100 bg-white pt-4 sm:flex-row sm:justify-end">
                  <Button
                    variant="outline"
                    onClick={handleCloseMassUploadModal}
                    disabled={isMassUploading}
                    className="w-full sm:w-auto"
                  >
                    Skip & Close
                  </Button>
                  <Button
                    onClick={executeMassUpload}
                    disabled={
                      isMassUploading ||
                      Object.keys(massUploadMatches).length === 0
                    }
                    className="w-full bg-[#2F2582] hover:bg-[#241c66] sm:min-w-[140px]"
                  >
                    {isMassUploading ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Uploading ({massUploadProgress.current}/
                        {massUploadProgress.total})
                      </>
                    ) : (
                      <>
                        <Upload className="mr-2 h-4 w-4" />
                        Start Upload
                      </>
                    )}
                  </Button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Delete Confirmation Modal */}
      <ConfirmationModal
        isOpen={!!confirmAction.type}
        title="Delete Product"
        message={`Are you sure you want to delete "${confirmAction.productName}"? This action cannot be undone.`}
        confirmText="Delete"
        cancelText="Cancel"
        onConfirm={executeDelete}
        onCancel={() => setConfirmAction({ type: null })}
        isLoading={!!actionLoading[`delete-${confirmAction.productId}`]}
        variant="danger"
      />

      {/* Import Preview Modal */}
      <AnimatePresence>
        {showImportModal && (
          <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 p-4 dark:bg-black/70">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border-2 border-gray-100 bg-white shadow-2xl dark:border-gray-700 dark:bg-gray-800"
            >
              {/* Header */}
              <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4 dark:border-gray-700">
                <div>
                  <h2 className="text-2xl font-bold text-gray-900 dark:text-white">
                    {importSummary ? "Import Complete" : "Import Preview"}
                  </h2>
                  <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
                    {importSummary
                      ? `${importSummary.success} succeeded, ${importSummary.failed} failed`
                      : `Review ${importPreview.length} product(s) before importing`}
                  </p>
                </div>
                <button
                  onClick={handleCloseImportModal}
                  className="rounded-lg p-2 text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-700 dark:hover:text-gray-300"
                  disabled={isImporting}
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Content */}
              <div className="flex-1 overflow-auto p-6">
                {/* Import Summary View */}
                {importSummary ? (
                  <div className="space-y-4">
                    {/* Summary Stats */}
                    <div className="flex gap-4">
                      <div className="flex-1 rounded-lg bg-green-50 p-4 dark:bg-green-900/20">
                        <div className="flex items-center gap-2">
                          <CheckCircle className="h-5 w-5 text-green-600 dark:text-green-400" />
                          <span className="text-sm font-medium text-green-800 dark:text-green-300">
                            {importSummary.success} Imported
                          </span>
                        </div>
                      </div>
                      {importSummary.failed > 0 && (
                        <div className="flex-1 rounded-lg bg-red-50 p-4 dark:bg-red-900/20">
                          <div className="flex items-center gap-2">
                            <AlertCircle className="h-5 w-5 text-red-600 dark:text-red-400" />
                            <span className="text-sm font-medium text-red-800 dark:text-red-300">
                              {importSummary.failed} Failed
                            </span>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Details */}
                    <div className="max-h-60 overflow-auto rounded-lg border border-gray-200 bg-gray-50 p-4 dark:border-gray-600 dark:bg-gray-700">
                      <p className="mb-2 text-xs font-medium text-gray-600 dark:text-gray-400">
                        Import Details:
                      </p>
                      <div className="space-y-1 font-mono text-xs">
                        {importSummary.details.map((detail, i) => (
                          <div
                            key={i}
                            className={
                              detail.startsWith("✓")
                                ? "text-green-700 dark:text-green-400"
                                : "text-red-700 dark:text-red-400"
                            }
                          >
                            {detail}
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Progress Bar (during import) */}
                    {isImporting && importProgress.total > 0 && (
                      <div className="mb-4">
                        <div className="mb-2 flex items-center justify-between text-sm">
                          <span className="text-gray-600 dark:text-gray-400">
                            Importing products...
                          </span>
                          <span className="font-medium text-gray-900 dark:text-white">
                            {importProgress.current} / {importProgress.total}
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-gray-700">
                          <div
                            className="h-full rounded-full bg-[#2F2582] transition-all duration-300"
                            style={{
                              width: `${(importProgress.current / importProgress.total) * 100}%`,
                            }}
                          />
                        </div>
                      </div>
                    )}

                    {/* Skipped Rows Warning */}
                    {skippedRows.length > 0 && (
                      <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-4 dark:border-amber-700 dark:bg-amber-900/20">
                        <div className="flex items-start gap-3">
                          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
                          <div className="flex-1">
                            <p className="font-semibold text-amber-800 dark:text-amber-300">
                              {skippedRows.length} row(s) skipped
                            </p>
                            <ul className="mt-2 space-y-1 text-sm text-amber-700 dark:text-amber-400">
                              {skippedRows.slice(0, 5).map((skip, i) => (
                                <li key={i}>
                                  Row {skip.row}: {skip.reason}
                                </li>
                              ))}
                              {skippedRows.length > 5 && (
                                <li className="text-amber-600 dark:text-amber-500">
                                  ... and {skippedRows.length - 5} more
                                </li>
                              )}
                            </ul>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Missing SKUs Warning */}
                    {skuValidation.missingSkusCount > 0 && (
                      <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-4 dark:border-amber-700 dark:bg-amber-900/20">
                        <div className="flex items-center justify-between">
                          <div className="flex items-start gap-3">
                            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
                            <div className="flex-1">
                              <p className="font-semibold text-amber-800 dark:text-amber-300">
                                Missing SKUs detected
                              </p>
                              <p className="mt-1 text-sm text-amber-700 dark:text-amber-400">
                                {skuValidation.missingSkusCount} product(s) are
                                missing SKUs. SKUs are recommended for reliable
                                image matching.
                              </p>
                            </div>
                          </div>
                          <Button
                            onClick={handleAutoGenerateSkus}
                            size="sm"
                            className="bg-[#2F2582] text-xs hover:bg-[#241c66]"
                          >
                            Auto-generate Missing
                          </Button>
                        </div>
                      </div>
                    )}

                    {/* Duplicate SKUs in File Warning */}
                    {skuValidation.duplicatesInFile.length > 0 && (
                      <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-4 dark:border-red-700 dark:bg-red-900/20">
                        <div className="flex items-start gap-3">
                          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600 dark:text-red-400" />
                          <div className="flex-1">
                            <p className="font-semibold text-red-800 dark:text-red-300">
                              Duplicate SKUs in file
                            </p>
                            <p className="mt-1 text-sm text-red-700 dark:text-red-400">
                              The following SKUs appear multiple times in your
                              file. Each product must have a unique SKU.
                            </p>
                            <div className="mt-2 flex flex-wrap gap-2">
                              {skuValidation.duplicatesInFile.map((sku) => (
                                <span
                                  key={sku}
                                  className="inline-flex items-center rounded-full bg-red-100 px-2.5 py-0.5 font-mono text-xs font-medium text-red-800 dark:bg-red-800 dark:text-red-200"
                                >
                                  {sku}
                                </span>
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Existing SKUs in Database Warning */}
                    {skuValidation.existingInDb.length > 0 && (
                      <div className="mb-4 rounded-lg border border-orange-200 bg-orange-50 p-4 dark:border-orange-700 dark:bg-orange-900/20">
                        <div className="flex items-start gap-3">
                          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-orange-600 dark:text-orange-400" />
                          <div className="flex-1">
                            <p className="font-semibold text-orange-800 dark:text-orange-300">
                              SKUs already exist
                            </p>
                            <p className="mt-1 text-sm text-orange-700 dark:text-orange-400">
                              The following SKUs are already used by existing
                              products. These rows will fail during import.
                            </p>
                            <div className="mt-2 flex flex-wrap gap-2">
                              {skuValidation.existingInDb.map((sku) => (
                                <span
                                  key={sku}
                                  className="inline-flex items-center rounded-full bg-orange-100 px-2.5 py-0.5 font-mono text-xs font-medium text-orange-800 dark:bg-orange-800 dark:text-orange-200"
                                >
                                  {sku}
                                </span>
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Preview Table */}
                    {importPreview.length > 0 ? (
                      <div className="mb-4 overflow-hidden rounded-lg border-2 border-gray-200 dark:border-gray-600">
                        <table className="w-full">
                          <thead className="bg-gray-50 dark:bg-gray-700">
                            <tr>
                              <th className="px-4 py-3 text-left text-xs font-medium tracking-wider text-gray-500 uppercase dark:text-gray-400">
                                Name
                              </th>
                              <th className="px-4 py-3 text-left text-xs font-medium tracking-wider text-gray-500 uppercase dark:text-gray-400">
                                Image-matching code
                              </th>
                              <th className="px-4 py-3 text-left text-xs font-medium tracking-wider text-gray-500 uppercase dark:text-gray-400">
                                Categories
                              </th>
                              <th className="px-4 py-3 text-left text-xs font-medium tracking-wider text-gray-500 uppercase dark:text-gray-400">
                                Price (₹)
                              </th>
                              <th className="px-4 py-3 text-right text-xs font-medium tracking-wider text-gray-500 uppercase dark:text-gray-400">
                                Actions
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-200 bg-white dark:divide-gray-600 dark:bg-gray-800">
                            {importPreview.map((item, index) => (
                              <tr
                                key={index}
                                className="hover:bg-gray-50 dark:hover:bg-gray-700"
                              >
                                <td className="px-4 py-3 text-sm font-medium text-gray-900 dark:text-white">
                                  <div>{item.name}</div>
                                  {item.description && (
                                    <div className="max-w-xs truncate text-xs text-gray-500 dark:text-gray-400">
                                      {item.description}
                                    </div>
                                  )}
                                </td>
                                <td className="px-4 py-3 font-mono text-sm">
                                  <div className="relative">
                                    <input
                                      type="text"
                                      value={item.sku || ""}
                                      onChange={(e) =>
                                        handleUpdatePreviewSku(
                                          index,
                                          e.target.value,
                                        )
                                      }
                                      placeholder="Enter SKU"
                                      className={`w-full rounded border px-2 py-1 font-mono text-xs uppercase transition-colors focus:ring-2 focus:outline-none ${
                                        !item.sku
                                          ? "border-amber-300 bg-amber-50 focus:border-amber-500 focus:ring-amber-200"
                                          : skuValidation.duplicatesInFile.includes(
                                                item.sku,
                                              )
                                            ? "border-red-300 bg-red-50 focus:border-red-500 focus:ring-red-200"
                                            : skuValidation.existingInDb.includes(
                                                  item.sku,
                                                )
                                              ? "border-orange-300 bg-orange-50 focus:border-orange-500 focus:ring-orange-200"
                                              : "border-gray-200 focus:border-[#2F2582] focus:ring-[#2F2582]/20 dark:border-gray-600 dark:bg-gray-700"
                                      }`}
                                    />
                                    {(skuValidation.duplicatesInFile.includes(
                                      item.sku,
                                    ) ||
                                      skuValidation.existingInDb.includes(
                                        item.sku,
                                      ) ||
                                      !item.sku) && (
                                      <div
                                        className="absolute top-1/2 right-2 -translate-y-1/2"
                                        title={
                                          !item.sku
                                            ? "No SKU provided"
                                            : skuValidation.duplicatesInFile.includes(
                                                  item.sku,
                                                )
                                              ? "Duplicate SKU in file"
                                              : "SKU already exists in database"
                                        }
                                      >
                                        <AlertCircle
                                          className={`h-3.5 w-3.5 ${
                                            skuValidation.duplicatesInFile.includes(
                                              item.sku,
                                            )
                                              ? "text-red-500"
                                              : "text-orange-500"
                                          }`}
                                        />
                                      </div>
                                    )}
                                  </div>
                                </td>
                                <td className="px-4 py-3 text-sm text-gray-500 dark:text-gray-400">
                                  {item.parsedCategories &&
                                  item.parsedCategories.length > 0 ? (
                                    <div className="flex flex-wrap gap-1">
                                      {item.parsedCategories.map(
                                        (cat: any, i: number) => (
                                          <span
                                            key={i}
                                            className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${
                                              cat.matched
                                                ? "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400"
                                                : "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400"
                                            }`}
                                            title={
                                              cat.matched
                                                ? "Will be assigned"
                                                : "Category not found - will be skipped"
                                            }
                                          >
                                            {cat.matched ? (
                                              <CheckCircle className="mr-1 h-3 w-3" />
                                            ) : (
                                              <AlertCircle className="mr-1 h-3 w-3" />
                                            )}
                                            {cat.name}
                                          </span>
                                        ),
                                      )}
                                    </div>
                                  ) : (
                                    <span className="text-gray-400 dark:text-gray-500">
                                      —
                                    </span>
                                  )}
                                </td>
                                <td className="px-4 py-3 text-sm font-semibold text-gray-900 dark:text-white">
                                  {formatPrice(item.price)}
                                </td>
                                <td className="px-4 py-3 text-right">
                                  <button
                                    onClick={() =>
                                      handleRemoveFromPreview(index)
                                    }
                                    disabled={isImporting}
                                    className="rounded p-1 text-gray-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-50 dark:hover:bg-red-900/20 dark:hover:text-red-400"
                                    title="Remove from import"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <div className="mb-4 flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-gray-200 py-12 dark:border-gray-600">
                        <Package className="h-12 w-12 text-gray-400 dark:text-gray-500" />
                        <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
                          No valid products to import
                        </p>
                      </div>
                    )}

                    {/* Help Text */}
                    <div className="rounded-lg bg-blue-50 p-4 dark:bg-blue-900/20">
                      <div className="flex items-start gap-3">
                        <FileSpreadsheet className="mt-0.5 h-5 w-5 shrink-0 text-blue-600 dark:text-blue-400" />
                        <div className="text-sm text-blue-800 dark:text-blue-300">
                          <p className="mb-1 font-semibold">Import Tips:</p>
                          <ul className="list-inside list-disc space-y-1 text-blue-700 dark:text-blue-400">
                            <li>
                              <span className="inline-flex items-center gap-1">
                                <CheckCircle className="inline h-3 w-3 text-green-600" />{" "}
                                = category will be assigned
                              </span>
                            </li>
                            <li>
                              <span className="inline-flex items-center gap-1">
                                <AlertCircle className="inline h-3 w-3 text-red-600" />{" "}
                                = category not found (skipped)
                              </span>
                            </li>
                            <li>
                              Click the trash icon to remove individual products
                            </li>
                          </ul>
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </div>

              {/* Footer */}
              <div className="flex gap-3 border-t border-gray-100 px-6 py-4 dark:border-gray-700">
                {importSummary ? (
                  <Button
                    onClick={handleCloseImportModal}
                    className="flex-1 bg-[#2F2582] hover:bg-[#241c66]"
                  >
                    Done
                  </Button>
                ) : (
                  <>
                    <Button
                      onClick={handleCloseImportModal}
                      variant="outline"
                      disabled={isImporting}
                      className="flex-1 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-700"
                    >
                      Cancel
                    </Button>
                    <Button
                      onClick={handleBulkImport}
                      disabled={
                        isImporting ||
                        importPreview.length === 0 ||
                        skuValidation.duplicatesInFile.length > 0 ||
                        skuValidation.existingInDb.length > 0
                      }
                      className="flex-1 bg-[#2F2582] hover:bg-[#241c66]"
                    >
                      {isImporting ? (
                        <>
                          <div className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                          Importing {importProgress.current}/
                          {importProgress.total}...
                        </>
                      ) : (
                        <>
                          <Upload className="mr-2 h-4 w-4" />
                          Import {importPreview.length} Product(s)
                        </>
                      )}
                    </Button>
                  </>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Bulk SKU Update Modal */}
      <AnimatePresence>
        {showSkuUpdateModal && (
          <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 p-4 dark:bg-black/70">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border-2 border-gray-100 bg-white shadow-2xl dark:border-gray-700 dark:bg-gray-800"
            >
              {/* Header */}
              <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4 dark:border-gray-700">
                <div>
                  <h2 className="text-2xl font-bold text-gray-900 dark:text-white">
                    {skuUpdateSummary
                      ? "Image-matching codes updated"
                      : "Update image-matching codes"}
                  </h2>
                  <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
                    {skuUpdateSummary
                      ? `${skuUpdateSummary.updated} updated, ${skuUpdateSummary.failed} failed`
                      : `Review ${skuUpdatePreview.length} row(s) before updating`}
                  </p>
                </div>
                <button
                  onClick={handleCloseSkuUpdateModal}
                  className="rounded-lg p-2 text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-700 dark:hover:text-gray-300"
                  disabled={isUpdatingSkus}
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Content */}
              <div className="flex-1 overflow-auto p-6">
                {skuUpdateSummary ? (
                  <div className="space-y-4">
                    <div className="flex gap-4">
                      <div className="flex-1 rounded-lg bg-green-50 p-4 dark:bg-green-900/20">
                        <div className="flex items-center gap-2">
                          <CheckCircle className="h-5 w-5 text-green-600 dark:text-green-400" />
                          <span className="text-sm font-medium text-green-800 dark:text-green-300">
                            {skuUpdateSummary.updated} Updated
                          </span>
                        </div>
                      </div>
                      {skuUpdateSummary.failed > 0 && (
                        <div className="flex-1 rounded-lg bg-red-50 p-4 dark:bg-red-900/20">
                          <div className="flex items-center gap-2">
                            <AlertCircle className="h-5 w-5 text-red-600 dark:text-red-400" />
                            <span className="text-sm font-medium text-red-800 dark:text-red-300">
                              {skuUpdateSummary.failed} Failed
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                    <div className="max-h-60 overflow-auto rounded-lg border border-gray-200 bg-gray-50 p-4 dark:border-gray-600 dark:bg-gray-700">
                      <p className="mb-2 text-xs font-medium text-gray-600 dark:text-gray-400">
                        Update Details:
                      </p>
                      <div className="space-y-1 font-mono text-xs">
                        {skuUpdateSummary.details.map((detail, i) => (
                          <div
                            key={i}
                            className={
                              detail.startsWith("✓")
                                ? "text-green-700 dark:text-green-400"
                                : "text-red-700 dark:text-red-400"
                            }
                          >
                            {detail}
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="mb-4 rounded-lg bg-blue-50 p-4 text-sm text-blue-800 dark:bg-blue-900/20 dark:text-blue-300">
                      <p className="font-medium">Matching order:</p>
                      <ul className="mt-2 list-inside list-disc space-y-1">
                        <li>
                          <strong>Product ID</strong> (export products first to
                          get stable IDs)
                        </li>
                        <li>
                          <strong>Current image-matching code</strong> (case-insensitive)
                        </li>
                        <li>
                          <strong>Product name</strong> (must be unique)
                        </li>
                      </ul>
                      <p className="mt-2">
                        New image-matching codes can be in <code>new_sku</code>,{" "}
                        <code>SKU Number</code> or <code>SKU No</code>. If only
                        a <code>sku</code> column exists, it is treated as the
                        new value.
                      </p>
                    </div>

                    {skuUpdateSkipped.length > 0 && (
                      <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-4 dark:border-amber-700 dark:bg-amber-900/20">
                        <p className="font-semibold text-amber-800 dark:text-amber-300">
                          {skuUpdateSkipped.length} row(s) skipped
                        </p>
                        <ul className="mt-2 space-y-1 text-sm text-amber-700 dark:text-amber-400">
                          {skuUpdateSkipped.slice(0, 5).map((skip, i) => (
                            <li key={i}>
                              Row {skip.row}: {skip.reason}
                            </li>
                          ))}
                          {skuUpdateSkipped.length > 5 && (
                            <li>... and {skuUpdateSkipped.length - 5} more</li>
                          )}
                        </ul>
                      </div>
                    )}

                    {skuUpdateValidation.unmatched > 0 && (
                      <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-300">
                        {skuUpdateValidation.unmatched} row(s) could not be
                        matched to a product and will be skipped.
                      </div>
                    )}

                    {skuUpdateValidation.duplicatesInFile.length > 0 && (
                      <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-700 dark:bg-red-900/20 dark:text-red-300">
                        <p className="font-semibold">Duplicate SKUs in file</p>
                        <p className="mt-1">
                          {skuUpdateValidation.duplicatesInFile.join(", ")}
                        </p>
                      </div>
                    )}

                    {skuUpdateValidation.conflicts.length > 0 && (
                      <div className="mb-4 rounded-lg border border-orange-200 bg-orange-50 p-4 text-sm text-orange-800 dark:border-orange-700 dark:bg-orange-900/20 dark:text-orange-300">
                        <p className="font-semibold">
                          SKUs already used by other products
                        </p>
                        <p className="mt-1">
                          {skuUpdateValidation.conflicts.join(", ")}
                        </p>
                      </div>
                    )}

                    {skuUpdatePreview.length > 0 ? (
                      <div className="overflow-hidden rounded-lg border-2 border-gray-200 dark:border-gray-600">
                        <table className="w-full">
                          <thead className="bg-gray-50 dark:bg-gray-700">
                            <tr>
                              {[
                                "Row",
                                "Product",
                                "Matched via",
                                "Current code",
                                "New code",
                                "Actions",
                              ].map((header) => (
                                <th
                                  key={header}
                                  className="px-4 py-3 text-left text-xs font-medium tracking-wider text-gray-500 uppercase dark:text-gray-400"
                                >
                                  {header}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-200 bg-white dark:divide-gray-600 dark:bg-gray-800">
                            {skuUpdatePreview.map((row, index) => (
                              <tr key={index} className="hover:bg-gray-50 dark:hover:bg-gray-700">
                                <td className="px-4 py-3 text-xs text-gray-500">
                                  {row.rowNumber}
                                </td>
                                <td className="px-4 py-3 text-sm font-medium text-gray-900 dark:text-white">
                                  <div className="max-w-[220px] truncate">
                                    {row.productName || "—"}
                                  </div>
                                  {row.issue && (
                                    <div className="text-xs text-amber-600">
                                      {row.issue}
                                    </div>
                                  )}
                                </td>
                                <td className="px-4 py-3 text-xs text-gray-500">
                                  {row.matchMethod || "—"}
                                </td>
                                <td className="px-4 py-3 font-mono text-xs text-gray-500">
                                  {row.currentSku || "—"}
                                </td>
                                <td className="px-4 py-3 font-mono text-sm">
                                  <input
                                    type="text"
                                    value={row.newSku || ""}
                                    onChange={(e) =>
                                      handleEditSkuUpdateRow(
                                        index,
                                        e.target.value,
                                      )
                                    }
                                    placeholder="Enter SKU"
                                    className={`w-full rounded border px-2 py-1 font-mono text-xs uppercase ${
                                      skuUpdateValidation.duplicatesInFile.includes(
                                        row.newSku || "",
                                      ) ||
                                      skuUpdateValidation.conflicts.includes(
                                        row.newSku || "",
                                      )
                                        ? "border-red-300 bg-red-50"
                                        : "border-gray-200 focus:border-[#2F2582] dark:border-gray-600 dark:bg-gray-700"
                                    }`}
                                  />
                                </td>
                                <td className="px-4 py-3 text-right">
                                  <button
                                    onClick={() =>
                                      handleRemoveFromSkuUpdatePreview(index)
                                    }
                                    disabled={isUpdatingSkus}
                                    className="rounded p-1 text-gray-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
                                    title="Remove row"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <div className="mb-4 flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-gray-200 py-12 dark:border-gray-600">
                        <Package className="h-12 w-12 text-gray-400" />
                        <p className="mt-2 text-sm text-gray-500">
                          No valid rows to update
                        </p>
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Footer */}
              <div className="flex gap-3 border-t border-gray-100 px-6 py-4 dark:border-gray-700">
                {skuUpdateSummary ? (
                  <Button
                    onClick={handleCloseSkuUpdateModal}
                    className="flex-1 bg-[#2F2582] hover:bg-[#241c66]"
                  >
                    Done
                  </Button>
                ) : (
                  <>
                    <Button
                      onClick={handleDownloadSkuUpdateTemplate}
                      variant="outline"
                      className="dark:border-gray-600 dark:text-gray-300"
                    >
                      <FileSpreadsheet className="mr-2 h-4 w-4" />
                      Template
                    </Button>
                    <Button
                      onClick={handleCloseSkuUpdateModal}
                      variant="outline"
                      disabled={isUpdatingSkus}
                      className="flex-1 dark:border-gray-600 dark:text-gray-300"
                    >
                      Cancel
                    </Button>
                    <Button
                      onClick={handleBulkSkuUpdate}
                      disabled={
                        isUpdatingSkus ||
                        skuUpdatePreview.length === 0 ||
                        skuUpdateValidation.duplicatesInFile.length > 0 ||
                        skuUpdateValidation.conflicts.length > 0
                      }
                      className="flex-1 bg-[#2F2582] hover:bg-[#241c66]"
                    >
                      {isUpdatingSkus ? (
                        <>
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          Updating...
                        </>
                      ) : (
                        <>
                          <RefreshCw className="mr-2 h-4 w-4" />
                          Update codes ({skuUpdatePreview.length})
                        </>
                      )}
                    </Button>
                  </>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <MediaPickerModal
        isOpen={showMediaPicker}
        onClose={() => setShowMediaPicker(false)}
        onSelect={handleMediaSelect}
        allowMultiple={mediaPickerMode === "gallery"}
        allowedTypes={["image/jpeg", "image/png", "image/webp", "image/gif"]}
        title={
          mediaPickerMode === "main"
            ? "Select Product Image"
            : "Select Gallery Images"
        }
      />

      <ToastContainer toasts={toasts} removeToast={removeToast} />

      {/* Dependency Warning Modal */}
      <ConfirmationModal
        isOpen={dependencyErrorModal.isOpen}
        title="Cannot Delete Product"
        message={
          <div className="space-y-4 text-left">
            <p className="text-sm text-gray-600">
              The product{" "}
              <span className="font-bold text-gray-900">
                &quot;{dependencyErrorModal.productName}&quot;
              </span>{" "}
              is currently linked to existing customer orders.
            </p>
            <div className="rounded-xl border border-amber-100 bg-amber-50 p-4">
              <div className="flex gap-3">
                <AlertCircle className="h-5 w-5 shrink-0 text-amber-600" />
                <div>
                  <p className="text-xs font-bold tracking-wider text-amber-800 uppercase">
                    Business Rule
                  </p>
                  <p className="mt-1 text-sm leading-relaxed text-amber-700">
                    To preserve order history and ensure customer receipts
                    remain accurate, products that have been purchased cannot be
                    permanently deleted from the database.
                  </p>
                </div>
              </div>
            </div>
            <div className="rounded-xl border border-blue-100 bg-blue-50 p-4">
              <div className="flex gap-3">
                <Info className="h-5 w-5 shrink-0 text-blue-600" />
                <div>
                  <p className="text-xs font-bold tracking-wider text-blue-800 uppercase">
                    Pro-Tip
                  </p>
                  <p className="mt-1 text-sm leading-relaxed text-blue-700">
                    If you want to stop selling this product, we recommend{" "}
                    <span className="font-bold">Deactivating</span> it or
                    removing it from all categories. This keeps it hidden from
                    the shop while maintaining record integrity.
                  </p>
                </div>
              </div>
            </div>
          </div>
        }
        confirmText="I Understand"
        variant="info"
        onConfirm={() =>
          setDependencyErrorModal({ isOpen: false, productName: "" })
        }
        onCancel={() =>
          setDependencyErrorModal({ isOpen: false, productName: "" })
        }
        showCancel={false}
      />
    </div>
  );
}
