import { useUiLanguage } from '../../hooks/useUiLanguage.js';
import { translateText as uiText } from '../../utils/localization.js';
import { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import { getHeaders } from '../../utils/web';
import { useAlertDialog } from '../../contexts/AlertDialogContext';
import { useColorMode } from '../../contexts/ColorMode.jsx';
import SecondaryButton from '../common/SecondaryButton.tsx';
import {
  getUniqueVisibleImagePanelItems,
  resolveImagePanelAssetSource,
} from './imagePanelAssets.mjs';

const PROCESSOR_API = import.meta.env.VITE_PROCESSOR_API;
const DEFAULT_PAGE_SIZE = 20;

function getProcessorApiBaseUrl() {
  return typeof PROCESSOR_API === 'string' ? PROCESSOR_API.trim().replace(/\/+$/, '') : '';
}

function isAbsoluteAssetUrl(value) {
  return typeof value === 'string' && /^(https?:|data:|blob:)/i.test(value.trim());
}

function resolveImageAssetUrl(image = {}) {
  const rawPath = resolveImagePanelAssetSource(image);

  if (!rawPath) {
    return null;
  }

  const trimmedPath = rawPath.trim();
  if (isAbsoluteAssetUrl(trimmedPath)) {
    return trimmedPath;
  }
  if (trimmedPath.startsWith('//')) {
    return `https:${trimmedPath}`;
  }

  const baseUrl = getProcessorApiBaseUrl();
  const relativePath = trimmedPath.replace(/^\/+/, '');
  const normalizedPath = relativePath.includes('/')
    ? `/${relativePath.replace(/^assets\/generations\//, 'generations/')}`
    : `/generations/${relativePath}`;

  return baseUrl ? `${baseUrl}${normalizedPath}` : normalizedPath;
}

export default function ImagePanelContent() {
  useUiLanguage();
  const [images, setImages] = useState([]);
  const [pagination, setPagination] = useState({
    page: 1,
    pageSize: DEFAULT_PAGE_SIZE,
    totalPages: 1,
    totalItems: 0,
    hasNextPage: false,
    hasPreviousPage: false,
  });
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);
  const { openAlertDialog } = useAlertDialog();
  const { colorMode } = useColorMode();

  const textColor = 'text-fg';
  const secondaryTextColor = colorMode === "dark" ? "text-slate-400" : "text-slate-600";
  const cardBgColor = 'bg-surface';
  const borderColor = 'border-line';
  const mutedBg = colorMode === "dark" ? "bg-[#151720]" : "bg-slate-50";

  const fetchImages = useCallback(
    async (pageToLoad = 1) => {
      const headers = getHeaders();
      const config = {
        ...(headers || {}),
        params: {
          page: pageToLoad,
          pageSize: DEFAULT_PAGE_SIZE,
          finalOnly: true,
        },
      };

      try {
        setIsLoading(true);
        setError(null);
        const res = await axios.get(
          `${PROCESSOR_API}/accounts/user_image_generations`,
          config
        );

        const data = res.data ?? {};
        const items = Array.isArray(data.items)
          ? data.items
          : Array.isArray(data)
            ? data
            : [];

        setImages(getUniqueVisibleImagePanelItems(items));
        const paginationData = data.pagination || {};
        setPagination({
          page: paginationData.page ?? pageToLoad,
          pageSize: paginationData.pageSize ?? DEFAULT_PAGE_SIZE,
          totalPages: paginationData.totalPages ?? 1,
          totalItems: paginationData.totalItems ?? items.length,
          hasNextPage: paginationData.hasNextPage ?? false,
          hasPreviousPage: paginationData.hasPreviousPage ?? false,
        });
      } catch (err) {
        console.error('Failed to load user images', err);
        setImages([]);
        setPagination((prev) => ({
          ...prev,
          page: pageToLoad,
          totalPages: 1,
          totalItems: 0,
          hasNextPage: false,
          hasPreviousPage: false,
        }));
        setError(uiText("Unable to load your images right now."));
      } finally {
        setIsLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    fetchImages(1);
  }, [fetchImages]);

  const handleImageClick = (image) => {
    const imageUrl = resolveImageAssetUrl(image);
    const adComponent = (
      <div className={`space-y-4 ${textColor}`}>
        <div className="flex justify-between items-center">
          <a
            href={imageUrl || '#'}
            download
            className="inline-flex items-center rounded-lg bg-gradient-to-r from-blue-500 to-blue-600 px-4 py-2 text-sm font-semibold text-white shadow hover:opacity-90"
          >{uiText("Download image")}</a>
        </div>

        <img
          src={imageUrl || ''}
          alt={image.prompt}
          className="w-full h-full object-cover rounded-xl border shadow-sm"
        />
        <p className={`mt-2 text-sm rounded-lg border ${borderColor} ${mutedBg} ${secondaryTextColor} p-4`}>
          {image.prompt}
        </p>
      </div>
    );
    openAlertDialog(adComponent);
  };

  const handlePageChange = (nextPage) => {
    if (nextPage < 1) return;
    if (pagination.totalPages && nextPage > pagination.totalPages) return;
    fetchImages(nextPage);
  };

  return (
    <div className={`min-w-0 space-y-4 ${textColor}`}>
      {error && <div className="mb-4 text-sm text-red-500">{error}</div>}
      <div className={`rounded-lg border ${borderColor} ${cardBgColor} p-3 shadow-sm sm:p-4`}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {isLoading && (
            <div className={`col-span-full text-center text-sm ${secondaryTextColor}`}>{uiText("Loading images…")}</div>
          )}
          {!isLoading && images.length === 0 && (
            <div data-help-target="account-image-empty" className={`col-span-full text-center text-sm ${secondaryTextColor}`}>{uiText("No images found yet.")}</div>
          )}
          {images.map((image, index) => {
            const imageUrl = resolveImageAssetUrl(image);
            return (
              <div
                data-help-target={index === 0 ? "account-image" : undefined}
                key={image._id}
                className={`cursor-pointer rounded-lg overflow-hidden border ${borderColor} ${cardBgColor} shadow-sm transition hover:-translate-y-0.5 hover:shadow-md`}
                onClick={() => handleImageClick(image)}
              >
                <img
                  src={imageUrl || ''}
                  alt={image.prompt}
                  className="w-full aspect-square object-cover"
                />
                <div className={`border-t ${borderColor} px-3 py-2`}>
                  <p className={`text-sm ${secondaryTextColor} truncate`}>
                    {image.prompt ? `${image.prompt.split(' ').slice(0, 6).join(' ')}...` : ''}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <span className={`text-sm ${secondaryTextColor}`}>{uiText("Page {value0} of {value1} • {value2} total", { value0: pagination.page, value1: Math.max(pagination.totalPages, 1), value2: pagination.totalItems })}</span>
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <SecondaryButton
            disabled={!pagination.hasPreviousPage && pagination.page <= 1}
            onClick={() => handlePageChange(pagination.page - 1)}
            extraClasses="px-4 py-2"
            className="w-full sm:w-auto"
          >{uiText("Previous")}</SecondaryButton>
          <SecondaryButton
            disabled={!pagination.hasNextPage && pagination.page >= pagination.totalPages}
            onClick={() => handlePageChange(pagination.page + 1)}
            extraClasses="px-4 py-2"
            className="w-full sm:w-auto"
          >{uiText("Next")}</SecondaryButton>
        </div>
      </div>
    </div>
  );
}
