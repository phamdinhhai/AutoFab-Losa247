'use client';

import React, { FC, useCallback, useRef, useState } from 'react';
import Link from 'next/link';
import useSWR from 'swr';
import clsx from 'clsx';
import { useFetch } from '@postmill-ai/helpers/utils/custom.fetch';
import { isMarketingCoreNavigation } from '@postmill-ai/frontend/components/layout/top.menu';
import { useUser } from '@postmill-ai/frontend/components/layout/user.context';
import { usePermissions } from '@postmill-ai/frontend/components/layout/use-permissions';
import { getDriveUploadAvailability } from '@postmill-ai/frontend/components/media-tools/drive-upload';
import { useUppyUploader } from '@postmill-ai/frontend/components/files/new.uploader';
import { Dashboard } from '@uppy/react';
import { PlusIcon } from '@postmill-ai/frontend/components/ui/icons';
import { UPLOAD_ALLOWED_MIME_TYPES } from '@postmill-ai/helpers/upload-limits.client';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';

type FileUploaderProps = {
  folderId: string | null;
  onUploadComplete: () => void;
  variant?: 'default' | 'header';
};

export function FileUploader(props: FileUploaderProps) {
  const user = useUser();
  const permissions = usePermissions();
  const fetch = useFetch();
  const t = useT();
  const marketingCore = isMarketingCoreNavigation(user?.productProfile);
  const canUpload = permissions.hasPermission('media', 'create');
  const { data, error, mutate } = useSWR(
    marketingCore && canUpload ? ['drive-upload-availability', user?.orgId] : null,
    () => getDriveUploadAvailability(fetch),
  );
  if (!marketingCore) return <LegacyFileUploader {...props} />;
  if (!canUpload) return null;
  if (error) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span role="status">{t('drive_upload_unavailable', 'Drive uploads are unavailable. Check the storage connection and try again.')}</span>
        <button type="button" className="text-btnPrimaryAccent underline" onClick={() => void mutate()}>{t('retry', 'Retry')}</button>
      </div>
    );
  }
  if (!data) return null;
  if (data.enabled) {
    return (
      <Link href="/studio?draft=new" className="text-sm font-medium text-btnPrimaryAccent underline">
        {t('library_open_in_studio', 'Open in AI Studio')}
      </Link>
    );
  }
  return <LegacyFileUploader {...props} />;
}

const LegacyFileUploader: FC<FileUploaderProps> = ({ folderId, onUploadComplete, variant = 'default' }) => {
  const uploaderRef = useRef<HTMLInputElement>(null);
  const [loading, setLoading] = useState(false);
  const t = useT();

  const uppy = useUppyUploader({
    folderId,
    allowedFileTypes: Array.from(UPLOAD_ALLOWED_MIME_TYPES).join(','),
    onUploadSuccess: async () => {
      onUploadComplete();
    },
    onStart: () => setLoading(true),
    onEnd: () => setLoading(false),
  });

  const handleFileSelect = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setLoading(true);

    for (const file of files) {
      uppy.addFile(file);
    }

    if (e.target) e.target.value = '';
  }, [uppy]);

  const isHeader = variant === 'header';

  return (
    <div className={isHeader ? '' : 'mb-[10px]'}>
      <div className={clsx('flex items-center gap-[8px]', isHeader && 'flex-row-reverse')}>
        <button
          disabled={loading}
          onClick={() => uploaderRef.current?.click()}
          className={clsx(
            'relative cursor-pointer flex gap-[8px] h-[36px] px-[14px] justify-center items-center rounded-[8px] text-[13px] transition-all',
            isHeader
              ? 'bg-[#2B5CD3] text-white hover:opacity-90'
              : 'bg-btnSimple text-textColor hover:bg-boxHover'
          )}
        >
          {loading ? (
            <div className="w-[14px] h-[14px] border-2 border-white border-t-transparent rounded-full animate-spin" />
          ) : (
            <PlusIcon size={14} />
          )}
          <span className={loading ? 'invisible' : ''}>{t('upload', 'Upload')}</span>
        </button>
        <input
          ref={uploaderRef}
          type="file"
          onChange={handleFileSelect}
          className="hidden"
          multiple
        />
        <div className="flex-1 h-[36px] relative overflow-hidden uppyChange">
          <div className="absolute left-0 top-0 w-full h-full">
            <Dashboard
              uppy={uppy}
              id="file-manager-uploader"
              showProgressDetails
              hideUploadButton
              hideRetryButton
              hidePauseResumeButton
              hideCancelButton
              hideProgressAfterFinish
              height={36}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
