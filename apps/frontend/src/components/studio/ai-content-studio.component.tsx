'use client';

import { usePermissions } from '@postmill-ai/frontend/components/layout/use-permissions';
import { useUser } from '@postmill-ai/frontend/components/layout/user.context';
import { useIntegrationList, type ConnectedIntegration } from '@postmill-ai/frontend/components/launches/helpers/use.integration.list';

import { FC, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { isMarketingCoreNavigation } from '../layout/top.menu';
import { useRouter, useSearchParams } from 'next/navigation';
import { useFetch } from '@postmill-ai/helpers/utils/custom.fetch';
import { Button } from '@postmill-ai/react/form/button';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';
import { useVariables } from '@postmill-ai/react/helpers/variable.context';
import { useToaster } from '@postmill-ai/react/toaster/toaster';
import { PageHeader } from '@postmill-ai/frontend/components/ui/page-header';
import { StatusPill } from '@postmill-ai/frontend/components/ui/data-table';
import { useMediaPicker } from '@postmill-ai/frontend/components/media-tools/use-media-picker';
import type { MediaSelectorItem } from '@postmill-ai/frontend/components/media-tools/media-selector-modal';
import { useAiActive } from '@postmill-ai/frontend/components/layout/use-ai-active';
import { DraftReviewPanel, useDraftComponentSlots, useDraftReviews, type DraftAttachment } from './draft-review-panel';
import { DraftVersionsPanel } from './draft-versions-panel';
import { BriefContext } from '../briefs/content-briefs.component';
import { CoreAiPanel } from './core-ai-panel';
import {
  CompetitorContentItemRecord,
  useBrandsForCompetitors,
  useCompetitorItem,
  useCompetitorItems,
} from '@postmill-ai/frontend/components/competitors/use-competitors';

interface AttachedMedia {
  id: string;
  name: string;
  path: string;
  alt?: string;
  thumbnail?: string;
  mime?: string;
  kind?: MediaSelectorItem['type'];
}

interface ActionNotice {
  tone: 'success' | 'error' | 'warning';
  message: string;
}

interface LoadedPostContext {
  integrationId: string;
  settings?: Record<string, unknown>;
  publishDate?: string;
  tags: Array<{ value: string; label: string }>;
}

function isVideoMedia(path: string): boolean {
  return /\.(mp4|mov|webm|m4v|ogg)(\?|#|$)/i.test(path);
}

function draftMedia(backendUrl: string, draftId: string, files: DraftAttachment[]): AttachedMedia[] {
  const base = (backendUrl || '').replace(/\/$/, '');
  return files.map((file) => ({
    id: file.fileId,
    name: file.name,
    path: `${base}/content-drafts/${encodeURIComponent(draftId)}/attachments/${encodeURIComponent(file.fileId)}?inline=1`,
    mime: file.mime,
  }));
}

function parsePostImages(raw: unknown): AttachedMedia[] {
  if (!raw) return [];
  try {
    const arr = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!Array.isArray(arr)) return [];
    return arr
      .map((item: any, idx: number): AttachedMedia | null => {
        const path = typeof item === 'string' ? item : item?.url || item?.path;
        if (!path || typeof path !== 'string') return null;
        return {
          id: item?.id || `media-${idx}`,
          name: item?.name || path.split('/').pop() || 'media',
          path,
          alt: typeof item?.alt === 'string' ? item.alt : undefined,
          thumbnail: typeof item?.thumbnail === 'string' && /^https?:\/\//i.test(item.thumbnail)
            ? item.thumbnail : undefined,
        };
      })
      .filter((x): x is AttachedMedia => x !== null);
  } catch {
    return [];
  }
}

export const AiContentStudioComponent: FC = () => {
  const t = useT();
  const fetch = useFetch();
  const toaster = useToaster();
  const { backendUrl } = useVariables();
  const searchParams = useSearchParams();
  const router = useRouter();
  const requestedPostId = searchParams.get('postId');
  const copyPostId = requestedPostId ? null : searchParams.get('copyPostId');
  const requestedTextDraftId = requestedPostId || copyPostId ? null : searchParams.get('draftId');
  const newDraftCampaignId = !requestedPostId && !copyPostId && !requestedTextDraftId &&
    searchParams.get('draft') === 'new' ? searchParams.get('campaignId') : null;
  const newDraftPlannedItemId = newDraftCampaignId ? searchParams.get('plannedItemId') : null;
  const user = useUser();
  const marketingCore = isMarketingCoreNavigation(user?.productProfile);
  const textDraftMode = !requestedPostId && !copyPostId &&
    (marketingCore || Boolean(requestedTextDraftId) || searchParams.get('draft') === 'new');
  const [textDraft, setTextDraft] = useState<{
    id: string; revision: number; campaignId?: string | null; briefId?: string | null;
    plannedItemId?: string | null; componentReviewRequired?: boolean;
    driveSnapshots?: { kind: string; status: string }[];
    captionProvenance?: {
      origin: 'AI' | 'HYBRID'; model: string; initiatingActorId?: string; rework?: { slotId: string; reviewId: string };
    } | null;
  } | null>(null);
  const componentSlots = useDraftComponentSlots(marketingCore ? textDraft : null);
  const captionRework = componentSlots.data?.slots.find((slot) => slot.role === 'TEXT' && slot.assignment === 'AI' &&
    (!slot.assigneeUserId || slot.assigneeUserId === user?.id) &&
    slot.selectedReview?.status === 'CHANGES_REQUESTED' && slot.selectedReviewId);
  const imageRework = componentSlots.data?.slots.find((slot) => slot.role === 'IMAGE' && slot.assignment === 'AI' &&
    (!slot.assigneeUserId || slot.assigneeUserId === user?.id) &&
    slot.selectedReview?.status === 'CHANGES_REQUESTED' && slot.selectedReviewId);
  const captionFeedback = useDraftReviews(
    textDraft?.id ?? null,
    0,
    'CHANGES_REQUESTED',
    Boolean(captionRework || imageRework),
  );
  const [textDraftConflict, setTextDraftConflict] = useState(false);
  const textDraftCommand = useRef<{ id: string; body: string } | null>(null);
  const restoredCaption = useRef<{ draftId: string; revision: number; content: string } | null>(null);
  const [loadedCopyId, setLoadedCopyId] = useState<string | null>(null);
  const [loadedPostContext, setLoadedPostContext] = useState<LoadedPostContext | null>(null);
  const aiActive = useAiActive();
  const permissions = usePermissions();

  const { data: brands, error: brandsError } = useBrandsForCompetitors();
  const { data: integrationsData, error: integrationsError } =
    useIntegrationList<ConnectedIntegration[]>();
  const {
    data: competitorData,
    error: competitorListError,
    mutate: mutateCompetitors,
  } = useCompetitorItems('sortBy=score&limit=25');

  const integrations = useMemo(
    () => (integrationsData || []).filter((i) => !i.disabled),
    [integrationsData],
  );

  // Left Context Panel state
  const [brandId, setBrandId] = useState('');
  const [integrationId, setIntegrationId] = useState('');
  const [selectedItemId, setSelectedItemId] = useState('');
  const [language, setLanguage] = useState<'vi' | 'en'>('vi');
  const [format, setFormat] = useState<'post' | 'carousel' | 'video' | 'story'>('post');
  const [tone, setTone] = useState('');
  const [objective, setObjective] = useState('');
  const [generateMedia, setGenerateMedia] = useState(false);

  // Direct lookup by itemId (GR-G13): resolves any authorized org item even outside top-25
  const {
    data: directResearchItem,
    error: directItemError,
    isLoading: directItemLoading,
    mutate: mutateDirectItem,
  } = useCompetitorItem(selectedItemId || null);

  const researchItems = useMemo<CompetitorContentItemRecord[]>(() => {
    const list = competitorData?.items || [];
    if (directResearchItem && !list.some((i) => i.id === directResearchItem.id)) {
      return [directResearchItem, ...list];
    }
    return list;
  }, [competitorData, directResearchItem]);

  // Center Content Canvas & persistent native draft identity (GR-G12)
  const [canvasContent, setCanvasContent] = useState('');
  const [previousCanvasContent, setPreviousCanvasContent] = useState<string | null>(null);
  const [attachedMedia, setAttachedMedia] = useState<AttachedMedia[]>([]);
  const [previewMode, setPreviewMode] = useState(false);
  const [contextCollapsed, setContextCollapsed] = useState(false);

  const selectedBrand = useMemo(
    () => (brands || []).find((b) => b.id === brandId) || null,
    [brands, brandId],
  );

  const [draftPostId, setDraftPostId] = useState<string | null>(null);
  const [draftApprovalStatus, setDraftApprovalStatus] = useState<string | null>(null);
  const [draftDirty, setDraftDirty] = useState(false);
  const [loadingDraft, setLoadingDraft] = useState(false);

  // Action states & truthful feedback (GR-G14)
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<ActionNotice | null>(null);

  useEffect(() => {
    const fromQuery = searchParams.get('itemId');
    if (fromQuery) {
      setSelectedItemId(fromQuery);
    }
  }, [searchParams]);

  useEffect(() => {
    if (!requestedTextDraftId || textDraft?.id === requestedTextDraftId) return;
    const abort = new AbortController();
    async function loadTextDraft() {
      setLoadingDraft(true);
      try {
        const response = await fetch('/content-drafts/' + encodeURIComponent(requestedTextDraftId!), {
          signal: abort.signal,
        });
        if (!response.ok) throw new Error();
        const draft = await response.json();
        if (abort.signal.aborted) return;
        setTextDraft({
          id: draft.id, revision: draft.revision, campaignId: draft.campaignId, briefId: draft.briefId,
          plannedItemId: draft.plannedItemId, componentReviewRequired: draft.componentReviewRequired,
          driveSnapshots: draft.driveSnapshots,
          captionProvenance: draft.captionProvenance,
        });
        setCanvasContent(draft.content);
        setBrandId(draft.brandId || '');
        setAttachedMedia(draftMedia(backendUrl, draft.id, draft.attachments ?? []));
        setDraftDirty(false);
        setTextDraftConflict(false);
      } catch {
        if (!abort.signal.aborted) setActionNotice({
          tone: 'error',
          message: t('studio_load_draft_failed', 'Could not load the requested draft.'),
        });
      } finally {
        if (!abort.signal.aborted) setLoadingDraft(false);
      }
    }
    void loadTextDraft();
    return () => abort.abort();
  }, [requestedTextDraftId, textDraft?.id, backendUrl, fetch, t]);

  // Reopen existing native draft by ?postId=... (GR-G12)
  useEffect(() => {
    const queryPostId = requestedPostId || copyPostId;
    if (!queryPostId) return;
    let cancelled = false;

    const loadDraft = async () => {
      setLoadingDraft(true);
      setActionNotice(null);
      try {
        const res = await fetch(`/posts/${encodeURIComponent(queryPostId)}`);
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(
            data?.message || t('studio_load_draft_failed', 'Could not load the requested draft.'),
          );
        }
        const post = Array.isArray(data?.posts) ? data.posts[0] : data?.post || data;
        if (cancelled) return;
        if (!post?.id || (!copyPostId && post.state !== 'DRAFT') || post.parentPostId || data.posts?.length > 1) {
          throw new Error(t('studio_single_draft_only', 'Open a single draft to edit it in AI Studio.'));
        }

        setDraftPostId(copyPostId ? null : post.id);
        setLoadedCopyId(copyPostId);
        setDraftApprovalStatus(copyPostId ? null : post.approvalStatus || null);
        setCanvasContent(post.content || '');
        setAttachedMedia(parsePostImages(post.image));
        const postIntegrationId = post.integration?.id || post.integrationId || '';
        setIntegrationId(postIntegrationId);
        setLoadedPostContext({
          integrationId: postIntegrationId,
          settings: data.settings,
          publishDate: copyPostId ? undefined : post.publishDate,
          tags: Array.isArray(post.tags)
            ? post.tags.flatMap(({ tag }: { tag?: { id: string; name: string } }) =>
                tag ? [{ value: tag.id, label: tag.name }] : [])
            : [],
        });
        if (post.brandId) setBrandId(post.brandId);
        if (post.competitorItemId) setSelectedItemId(post.competitorItemId);
        setDraftDirty(false);
      } catch (err: any) {
        if (!cancelled) {
          setActionNotice({
            tone: 'error',
            message:
              err?.message || t('studio_load_draft_failed', 'Could not load the requested draft.'),
          });
        }
      } finally {
        if (!cancelled) setLoadingDraft(false);
      }
    };

    void loadDraft();
    return () => {
      cancelled = true;
    };
  }, [requestedPostId, copyPostId, fetch, t]);

  const selectedResearchItem = useMemo(
    () =>
      (directResearchItem && directResearchItem.id === selectedItemId
        ? directResearchItem
        : null) ||
      researchItems.find((i) => i.id === selectedItemId) ||
      null,
    [directResearchItem, researchItems, selectedItemId],
  );

  const activeIntegration = useMemo(
    () => integrationId ? integrations.find((i) => i.id === integrationId) || null : integrations[0] || null,
    [integrations, integrationId],
  );

  const markDirty = () => {
    setDraftDirty(true);
    if (draftApprovalStatus === 'approved') {
      // Reflect backend approval invalidation transparently when material changes
      setDraftApprovalStatus('pending');
    }
  };

  const attachFiles = (items: MediaSelectorItem[]) => {
    setAttachedMedia((previous) => {
      const selected = new Map(previous.map((file) => [file.id, file]));
      for (const { fileId, name, thumbnail, url, type } of items) {
        if (url && fileId && type !== 'audio' && !selected.has(fileId)) {
          selected.set(fileId, { id: fileId, name: name || fileId, path: url, thumbnail, kind: type });
        }
      }
      return Array.from(selected.values());
    });
    markDirty();
  };

  const mediaPicker = useMediaPicker({
    title: t('studio_pick_media', 'Select Media for Post'),
    kinds: ['image', 'video'],
    requireFile: true,
    ...(textDraftMode
      ? { tabs: ['My Files'] as const, multiple: true, onConfirm: attachFiles }
      : { onSelect: (item: MediaSelectorItem) => attachFiles([item]) }),
  });

  const moveAttachment = (position: number, offset: -1 | 1) => {
    setAttachedMedia((previous) => {
      const movingTo = position + offset;
      if (movingTo < 0 || movingTo >= previous.length) return previous;
      const reordered = [...previous];
      [reordered[position], reordered[movingTo]] = [reordered[movingTo], reordered[position]];
      return reordered;
    });
    markDirty();
  };

  const handleStartNewDraft = () => {
    if (requestedTextDraftId) router.replace('/studio?draft=new');
    else if (requestedPostId || copyPostId) router.replace('/studio');
    setTextDraft(null);
    setTextDraftConflict(false);
    textDraftCommand.current = null;
    setDraftPostId(null);
    setLoadedPostContext(null);
    setDraftApprovalStatus(null);
    setCanvasContent('');
    setPreviousCanvasContent(null);
    setAttachedMedia([]);
    setDraftDirty(false);
    setActionNotice(null);
  };

  /**
   * Persist current working draft to native Postmill /posts.
   * First create establishes draftPostId; every subsequent save updates that exact
   * draft in place rather than creating duplicates (GR-G12).
   */
  const persistNativeDraft = async (): Promise<string | null> => {
    if (!canvasContent.trim()) {
      const msg = t('studio_empty_canvas', 'Write or generate content before saving.');
      setActionNotice({ tone: 'warning', message: msg });
      toaster.show(msg, 'warning');
      return null;
    }
    if (!activeIntegration) {
      const msg = t(
        'competitor_select_channel',
        'Connect and select at least one target channel first.',
      );
      setActionNotice({ tone: 'warning', message: msg });
      toaster.show(msg, 'warning');
      return null;
    }

    const unsupported = attachedMedia.find((media) => !/\.(png|jpe?g|gif|webp|mp4)([?#]|$)/i.test(media.path));
    if (unsupported) {
      throw new Error(t('studio_unsupported_attachment', 'Use PNG, JPEG, GIF, WebP, or MP4 for {{name}}.', { name: unsupported.name }));
    }
    const res = await fetch('/posts', {
      method: 'POST',
      body: JSON.stringify({
        type: 'draft',
        date: loadedPostContext?.publishDate || new Date(Date.now() + 3_600_000).toISOString(),
        shortLink: false,
        brandId: brandId || undefined,
        competitorItemId: selectedResearchItem?.id || undefined,
        tags: loadedPostContext?.tags || [],
        posts: [
          {
            type: 'draft',
            integration: { id: activeIntegration.id },
            settings: {
              ...(activeIntegration.id === loadedPostContext?.integrationId ? loadedPostContext.settings : {}),
              __type: activeIntegration.identifier,
            },
            value: [
              {
                id: draftPostId || undefined,
                delay: 0,
                content: canvasContent,
                image: attachedMedia.map((m) => ({
                  id: m.id,
                  path: m.path,
                  alt: m.alt,
                  thumbnail: m.thumbnail,
                })),
              },
            ],
          },
        ],
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.message || t('studio_save_failed', 'Could not save draft.'));
    }
    const savedId =
      (Array.isArray(data) ? data[0]?.postId || data[0]?.id : data?.postId || data?.id) ||
      draftPostId;
    if (!savedId) {
      throw new Error(t('studio_save_missing_id', 'Server did not return a saved draft identity.'));
    }

    setDraftPostId(savedId);
    setDraftDirty(false);
    return savedId;
  };

  const persistTextDraft = async (candidate?: { text: string; aiExecutionId: string }) => {
    const content = candidate?.text ?? canvasContent;
    if (!content.trim()) throw new Error(t('studio_empty_canvas', 'Write or generate content before saving.'));
    const body = JSON.stringify({
      content,
      brandId: brandId || null,
      campaignId: textDraft ? textDraft.campaignId ?? null : newDraftCampaignId,
      ...(!textDraft && newDraftPlannedItemId ? { plannedItemId: newDraftPlannedItemId } : {}),
      ...(!candidate && { attachmentIds: attachedMedia.map((file) => file.id) }),
    });
    const command = textDraft ? null : (textDraftCommand.current ??= { id: crypto.randomUUID(), body });
    const endpoint = textDraft ? '/content-drafts/' + encodeURIComponent(textDraft.id) : '/content-drafts';
    const restoration = restoredCaption.current;
    const restoreCaptionRevision = !candidate && restoration && restoration.draftId === textDraft?.id &&
      restoration.content === content ? restoration.revision : undefined;
    const response = await fetch(endpoint, {
      method: textDraft ? 'PUT' : 'POST',
      body: textDraft
        ? JSON.stringify({ ...JSON.parse(body), revision: textDraft.revision, aiExecutionId: candidate?.aiExecutionId, restoreCaptionRevision })
        : JSON.stringify({ ...JSON.parse(command!.body), commandId: command!.id }),
    });
    const draft = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (draft.code === 'DRAFT_REVISION_CONFLICT') {
        setTextDraftConflict(true);
        throw new Error(t('studio_text_draft_conflict', 'Someone saved a newer revision. Copy your edits before reloading.'));
      }
      if (candidate && draft.code === 'DRAFT_AI_CANDIDATE_MISMATCH') {
        throw new Error(t('studio_ai_candidate_mismatch', 'This suggestion no longer matches the saved draft. Reload the draft to check its latest revision.'));
      }
      if (response.status >= 400 && response.status < 500 && response.status !== 409) textDraftCommand.current = null;
      throw new Error(t('studio_save_failed', 'Could not save draft.'));
    }
    if (typeof draft.id !== 'string' || !Number.isInteger(draft.revision)) {
      throw new Error(t('studio_save_missing_id', 'Server did not return a saved draft identity.'));
    }
    setTextDraft({
      id: draft.id, revision: draft.revision, campaignId: draft.campaignId, briefId: draft.briefId,
      plannedItemId: draft.plannedItemId, componentReviewRequired: draft.componentReviewRequired,
      driveSnapshots: draft.driveSnapshots,
      captionProvenance: draft.captionProvenance,
    });
    if (candidate) setCanvasContent(content);
    setDraftDirty(Boolean(command && command.body !== body));
    if (!textDraft) router.replace('/studio?draftId=' + encodeURIComponent(draft.id));
    textDraftCommand.current = null;
    restoredCaption.current = null;
    return draft.id;
  };

  const readOnlyNativePost = marketingCore && !textDraftMode;
  const driveSaveStatus = textDraft?.driveSnapshots?.find(({ kind }) => kind === 'SAVED')?.status;
  const canSaveDraft = !readOnlyNativePost && permissions.hasPermission('posts', textDraftMode && textDraft ? 'update' : 'create');
  const canSubmitDraft = !marketingCore && !textDraftMode && permissions.hasPermission('posts', 'update') &&
    (Boolean(draftPostId && !draftDirty) || canSaveDraft);
  const draftUnavailable = Boolean(
    (requestedTextDraftId && requestedTextDraftId !== textDraft?.id) || textDraftConflict ||
    (requestedPostId && draftPostId !== requestedPostId) || (copyPostId && loadedCopyId !== copyPostId),
  );

  const draftWriteInFlight = useRef(false);

  const handleSaveDraft = async (candidate?: { text: string; aiExecutionId: string }) => {
    if (!canSaveDraft || draftUnavailable || draftWriteInFlight.current || (candidate && (!textDraft || draftDirty))) return false;
    draftWriteInFlight.current = true;
    setBusyAction('save');
    setActionNotice(null);
    try {
      const wasUpdate = Boolean(draftPostId || textDraft);
      const savedId = textDraftMode ? await persistTextDraft(candidate) : await persistNativeDraft();
      if (!savedId) return false;
      const msg = textDraftMode
        ? t('studio_text_draft_saved', 'Draft saved. Copy the current page link to reopen it.')
        : wasUpdate
        ? t('studio_draft_updated_ok', 'Updated existing native draft.')
        : t('studio_draft_created_ok', 'Saved new native draft.');
      setActionNotice({ tone: 'success', message: msg });
      toaster.show(msg, 'success');
      return true;
    } catch (err: any) {
      const msg = err?.message || t('studio_save_failed', 'Could not save draft.');
      setActionNotice({ tone: 'error', message: msg });
      toaster.show(msg, 'warning');
      return false;
    } finally {
      draftWriteInFlight.current = false;
      setBusyAction(null);
    }
  };

  const handleSubmitForApproval = async () => {
    if (!canSubmitDraft || draftUnavailable || draftWriteInFlight.current) return;
    draftWriteInFlight.current = true;
    setBusyAction('submit');
    setActionNotice(null);
    try {
      // Always persist latest edits first so Approval Center reviews exact edited material
      const savedId = !draftPostId || draftDirty ? await persistNativeDraft() : draftPostId;
      if (!savedId) return;

      const submitRes = await fetch(`/posts/${encodeURIComponent(savedId)}/submit-approval`, {
        method: 'POST',
      });
      const submitData = await submitRes.json().catch(() => ({}));
      if (!submitRes.ok) {
        throw new Error(
          submitData?.message ||
            t(
              'studio_submit_approval_failed',
              'Draft was saved, but submitting for approval failed. Please retry.',
            ),
        );
      }

      setDraftApprovalStatus('pending');
      const msg = t(
        'studio_draft_submitted_ok',
        'Saved latest draft and submitted to Approval Center.',
      );
      setActionNotice({ tone: 'success', message: msg });
      toaster.show(msg, 'success');
    } catch (err: any) {
      const msg = err?.message || t('studio_submit_approval_failed', 'Submit for approval failed.');
      setActionNotice({ tone: 'error', message: msg });
      toaster.show(msg, 'warning');
    } finally {
      draftWriteInFlight.current = false;
      setBusyAction(null);
    }
  };

  const handleGenerateFromResearch = async () => {
    if (textDraftMode || !canSaveDraft || draftUnavailable) return;
    if (!selectedResearchItem) {
      const msg = t(
        'studio_select_research_first',
        'Select a competitor research reference on the left panel first.',
      );
      setActionNotice({ tone: 'warning', message: msg });
      toaster.show(msg, 'warning');
      return;
    }
    if (!activeIntegration) {
      const msg = t(
        'competitor_select_channel',
        'Connect and select at least one target channel first.',
      );
      setActionNotice({ tone: 'warning', message: msg });
      toaster.show(msg, 'warning');
      return;
    }

    setBusyAction('generate');
    setActionNotice(null);
    try {
      const res = await fetch(
        `/competitors/items/${encodeURIComponent(selectedResearchItem.id)}/generate-draft`,
        {
          method: 'POST',
          body: JSON.stringify({
            integrationIds: [activeIntegration.id],
            brandId: brandId || undefined,
            language,
            format,
            tone: tone.trim() || undefined,
            extraInstructions: objective.trim() || undefined,
            generateMedia,
            forceRegenerate: Boolean(selectedResearchItem.generatedPostId || draftPostId),
            existingPostId: draftPostId || undefined,
          }),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.message || t('studio_generation_failed', 'AI generation failed'));
      }

      if (canvasContent.trim()) {
        setPreviousCanvasContent(canvasContent);
      }
      if (data.content) {
        setCanvasContent(data.content);
      }
      if (data.imageUrl) {
        setAttachedMedia((prev) => [
          ...prev,
          { id: `ai-${Date.now()}`, name: 'ai-generated.png', path: data.imageUrl },
        ]);
      }
      if (data.generatedPostId) {
        setDraftPostId(data.generatedPostId);
        setDraftApprovalStatus('pending');
        setDraftDirty(false);
      }
      await Promise.all([mutateCompetitors(), mutateDirectItem?.()]);
      const msg = t(
        'studio_generated_saved_ok',
        'AI generated brand-aligned content and updated the native draft.',
      );
      setActionNotice({ tone: 'success', message: msg });
      toaster.show(msg, 'success');
    } catch (err: any) {
      const msg = err?.message || t('studio_generation_failed', 'AI generation failed');
      setActionNotice({ tone: 'error', message: msg });
      toaster.show(msg, 'warning');
    } finally {
      setBusyAction(null);
    }
  };

  /**
   * Refine the user's current working draft in place via native POST /ai/refine (GR-G13).
   * Never discards edits by regenerating from competitor source; supports 1-click Undo.
   */
  const handleRefineCurrentDraft = async (instruction: string, actionKey: string) => {
    if (!canvasContent.trim()) {
      const msg = t(
        'studio_refine_needs_draft',
        'Write or generate a draft in the Content Canvas before running AI refinements.',
      );
      setActionNotice({ tone: 'warning', message: msg });
      toaster.show(msg, 'warning');
      return;
    }

    setBusyAction(`refine-${actionKey}`);
    setActionNotice(null);
    try {
      const res = await fetch('/ai/refine', {
        method: 'POST',
        body: JSON.stringify({
          content: canvasContent,
          instruction,
          brandId: brandId || undefined,
          platform: activeIntegration?.identifier || 'facebook',
          language,
          tone: tone.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.message || t('studio_refinement_failed', 'AI refinement failed'));
      }
      if (!data?.content) {
        throw new Error(t('studio_refine_empty', 'AI returned an empty refinement.'));
      }

      setPreviousCanvasContent(canvasContent);
      setCanvasContent(data.content);
      markDirty();
      const msg = t(
        'studio_refined_ok',
        'Refined your current draft. Review changes and save when ready.',
      );
      setActionNotice({ tone: 'success', message: msg });
      toaster.show(msg, 'success');
    } catch (err: any) {
      const msg = err?.message || t('studio_refinement_failed', 'AI refinement failed');
      setActionNotice({ tone: 'error', message: msg });
      toaster.show(msg, 'warning');
    } finally {
      setBusyAction(null);
    }
  };

  const handleUndoRefinement = () => {
    if (previousCanvasContent === null) return;
    setCanvasContent(previousCanvasContent);
    setPreviousCanvasContent(null);
    markDirty();
  };

  const quickAiPresets = [
    {
      key: 'hooks',
      label: t('studio_preset_hooks', 'Create 3 Strong Hooks'),
      instruction:
        'Strengthen the opening hook for Facebook feed readers and propose 2 alternate opening angles at the end while preserving the core message of the draft.',
    },
    {
      key: 'shorten',
      label: t('studio_preset_shorten', 'Short & Punchy'),
      instruction:
        'Tighten this draft to under 110 words with scannable bullet points and a crisp CTA while preserving the key facts.',
    },
    {
      key: 'story',
      label: t('studio_preset_story', 'Storytelling Tone'),
      instruction:
        'Reframe this draft into a natural storytelling flow (problem -> insight -> actionable tip -> CTA) without losing the original offer.',
    },
    {
      key: 'cta',
      label: t('studio_preset_cta', 'High-Conversion CTA'),
      instruction:
        'Upgrade the ending with a clear, natural call-to-action that invites comments and saves while keeping the rest of the draft intact.',
    },
  ];

  const loadErrors = [brandsError, !textDraftMode && integrationsError, competitorListError].filter(Boolean);

  return (
    <div className="flex flex-col gap-[16px] p-[16px] lg:p-[24px] text-textColor">
      {mediaPicker.element}

      <PageHeader
        title={textDraftMode ? t('studio_content_canvas', 'Content Editor') : t('nav_ai_studio', 'AI Content Studio')}
        description={textDraftMode ? t(
          'studio_text_draft_description',
          'Write and save a text draft before choosing a channel.',
        ) : t(
          'studio_description',
          'Compose original, brand-aligned posts from competitor research, preview for your target channel, and submit native drafts directly to Approval Center.',
        )}
        action={
          <div className="flex flex-wrap items-center gap-[8px]">
            {(draftPostId || textDraft) && (
              <Button secondary onClick={handleStartNewDraft} disabled={busyAction !== null}>
                {t('studio_new_draft', 'New Draft')}
              </Button>
            )}
            {!marketingCore && !textDraftMode && <Link
              href="/media/designer"
              className="inline-flex h-[36px] items-center rounded-[8px] border border-newTableBorder bg-newBgColorInner px-[12px] text-[13px] font-[500] text-textColor hover:bg-boxHover"
            >
              {t('designer', 'Creative Designer')}
            </Link>}
            <Button
              secondary
              loading={busyAction === 'save'}
              disabled={!canSaveDraft || draftUnavailable || (busyAction !== null && busyAction !== 'save')}
              onClick={() => void handleSaveDraft()}
            >
              {draftPostId || textDraft
                ? t('studio_update_draft', 'Save Changes')
                : t('studio_save_draft', 'Save Draft')}
            </Button>
            {!marketingCore && !textDraftMode && <Button
              loading={busyAction === 'submit'}
              disabled={!canSubmitDraft || draftUnavailable || (busyAction !== null && busyAction !== 'submit')}
              onClick={handleSubmitForApproval}
            >
              {t('studio_submit_approval', 'Submit for Approval')}
            </Button>}
            {textDraftConflict && (
              <Button secondary onClick={() => window.location.reload()}>
                {t('studio_reload_saved_draft', 'Reload saved draft')}
              </Button>
            )}
          </div>
        }
      />

      {!marketingCore && !textDraftMode && aiActive === false && (
        <div className="flex flex-wrap items-center justify-between gap-[10px] rounded-[12px] border border-priorityMedium/40 bg-priorityMedium/10 px-[16px] py-[12px] text-[13px]">
          <span>
            {t(
              'studio_ai_unconfigured',
              'No AI provider is active for this workspace yet. You can write and save native drafts manually, or configure an AI provider to unlock one-click AI generation.',
            )}
          </span>
          <Link
            href="/settings/ai/llm-providers"
            className="font-[600] text-btnPrimaryAccent underline"
          >
            {t('studio_configure_ai', 'Configure AI Provider')}
          </Link>
        </div>
      )}

      {loadErrors.length > 0 && (
        <div className="rounded-[12px] border border-dangerText/40 bg-dangerText/10 px-[16px] py-[10px] text-[13px] text-dangerText">
          {t(
            'studio_context_load_error',
            'Some workspace context failed to load (channels, brands, or research items). Check your connection or permissions before publishing.',
          )}
        </div>
      )}

      {actionNotice && (
        <div
          role="status"
          className={`rounded-[12px] border px-[16px] py-[10px] text-[13px] ${
            actionNotice.tone === 'error'
              ? 'border-dangerText/40 bg-dangerText/10 text-dangerText'
              : actionNotice.tone === 'warning'
                ? 'border-priorityMedium/40 bg-priorityMedium/10 text-priorityMedium'
                : 'border-positive/40 bg-positive/10 text-positive'
          }`}
        >
          {actionNotice.message}
        </div>
      )}

      <div className="grid grid-cols-1 gap-[16px] xl:grid-cols-12">
        {/* Panel 1: Collapsible Context Panel (Google Docs + Gemini layout) */}
        {textDraft?.briefId && <BriefContext id={textDraft.briefId} />}
        {!contextCollapsed && (
          <section className="xl:col-span-3 flex flex-col gap-[12px] rounded-[16px] border border-newTableBorder bg-newBgColorInner p-[16px]">
            <div className="flex items-center justify-between gap-[8px]">
              <h2 className="text-[14px] font-[600]">
                {t('studio_context_panel', '1. Context & Strategy')}
              </h2>
              <button
                type="button"
                onClick={() => setContextCollapsed(true)}
                className="rounded-full border border-newTableBorder px-[8px] py-[2px] text-[11px] font-[500] text-newTableText hover:text-textColor hover:bg-boxHover cursor-pointer"
              >
                {t('studio_hide_context', 'Collapse')}
              </button>
            </div>

          <div className="flex flex-col gap-[10px] text-[13px]">
            <label className="flex flex-col gap-[4px]">
              <span className="text-[12px] font-[500] text-newTableText">
                {t('studio_brand_voice', 'Brand Voice & Knowledge')}
              </span>
              <select
                value={brandId}
                onChange={(e) => {
                  setBrandId(e.target.value);
                  markDirty();
                }}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-[13px] text-textColor"
              >
                <option value="">{t('competitors_default_brand', 'Default Brand Voice')}</option>
                {(brands || []).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>

            {!textDraftMode && <label className="flex flex-col gap-[4px]">
              <span className="text-[12px] font-[500] text-newTableText">
                {t('studio_target_channel', 'Target Channel')}
              </span>
              <select
                value={integrationId}
                onChange={(e) => {
                  setIntegrationId(e.target.value);
                  markDirty();
                }}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-[13px] text-textColor"
              >
                {integrations.length === 0 ? (
                  <option value="">{t('competitors_no_channels', 'No connected channel')}</option>
                ) : (
                  integrations.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name} ({i.identifier})
                    </option>
                  ))
                )}
              </select>
            </label>}

            <label className="flex flex-col gap-[4px]">
              <span className="text-[12px] font-[500] text-newTableText">
                {t('studio_research_ref', 'Market Research Reference')}
              </span>
              <select
                value={selectedItemId}
                onChange={(e) => setSelectedItemId(e.target.value)}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-[13px] text-textColor"
              >
                <option value="">{t('studio_no_reference', 'None (write from scratch)')}</option>
                {researchItems.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.aiOverallScore !== null && item.aiOverallScore !== undefined
                      ? `[${item.aiOverallScore}] `
                      : ''}
                    {(item.title || item.content).slice(0, 65)}
                  </option>
                ))}
              </select>
              {selectedItemId && directItemLoading && !selectedResearchItem && (
                <span className="text-[11px] text-newTableText">
                  {t('studio_loading_research_item', 'Loading referenced research item...')}
                </span>
              )}
              {selectedItemId && directItemError && !selectedResearchItem && (
                <span className="text-[11px] text-dangerText">
                  {directItemError.message ||
                    t(
                      'studio_research_item_not_found',
                      'Referenced research item could not be found in this workspace.',
                    )}
                </span>
              )}
            </label>

            {!marketingCore && <><div className="grid grid-cols-2 gap-[8px]">
              <label className="flex flex-col gap-[4px]">
                <span className="text-[12px] font-[500] text-newTableText">
                  {t('studio_language', 'Language')}
                </span>
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value as 'vi' | 'en')}
                  className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-[13px] text-textColor"
                >
                  <option value="vi">Tiếng Việt</option>
                  <option value="en">English</option>
                </select>
              </label>

              <label className="flex flex-col gap-[4px]">
                <span className="text-[12px] font-[500] text-newTableText">
                  {t('studio_format', 'Format')}
                </span>
                <select
                  value={format}
                  onChange={(e) => setFormat(e.target.value as any)}
                  className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-[13px] text-textColor"
                >
                  <option value="post">Facebook Post</option>
                  <option value="carousel">Carousel</option>
                  <option value="video">Video Script</option>
                  <option value="story">Story</option>
                </select>
              </label>
            </div>

            <label className="flex flex-col gap-[4px]">
              <span className="text-[12px] font-[500] text-newTableText">
                {t('studio_tone', 'Tone of Voice')}
              </span>
              <input
                value={tone}
                onChange={(e) => setTone(e.target.value)}
                placeholder={t('studio_tone_placeholder', 'e.g. Expert, friendly, concise')}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-[13px] text-textColor"
              />
            </label>

            <label className="flex flex-col gap-[4px]">
              <span className="text-[12px] font-[500] text-newTableText">
                {t('studio_objective', 'Campaign Objective / Brief')}
              </span>
              <textarea
                rows={3}
                value={objective}
                onChange={(e) => setObjective(e.target.value)}
                placeholder={marketingCore ? t('studio_core_body', 'Draft your post here.') : t(
                  'studio_objective_placeholder',
                  'Audience pain point, offer highlight, or mandatory talking points...',
                )}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-[13px] text-textColor"
              />
            </label>

            <label className="flex items-center gap-[8px] text-[12px] text-newTableText">
              <input
                type="checkbox"
                checked={generateMedia}
                onChange={(e) => setGenerateMedia(e.target.checked)}
              />
              {t('competitors_generate_ai_image', 'Auto-generate AI image')}
            </label></>}
          </div>
        </section>
        )}

        {/* Panel 2: Dominant Content Canvas (Google Docs-style document sheet) */}
        <section
          className={`${
            marketingCore
              ? (contextCollapsed ? 'xl:col-span-12' : 'xl:col-span-9')
              : (contextCollapsed ? 'xl:col-span-9' : 'xl:col-span-6')
          } flex flex-col gap-[12px] rounded-[16px] border border-newTableBorder bg-newBgColorInner p-[20px] shadow-xs`}
        >
          <div className="flex flex-wrap items-center justify-between gap-[8px]">
            <div className="flex items-center gap-[8px]">
              {contextCollapsed && (
                <button
                  type="button"
                  onClick={() => setContextCollapsed(false)}
                  className="rounded-full border border-newTableBorder px-[10px] py-[3px] text-[11px] font-[600] text-btnPrimaryAccent hover:bg-boxHover cursor-pointer"
                >
                  + {t('studio_show_context', 'Context')}
                </button>
              )}
              <h2 className="text-[15px] font-[600]">
                {t('studio_content_canvas', 'Content Editor')}
              </h2>
              {(draftPostId || textDraft) && (
                <StatusPill
                  status={draftDirty ? 'amber' : 'green'}
                  label={
                    draftDirty
                      ? t('studio_unsaved_changes', 'Unsaved edits')
                      : draftApprovalStatus || t('studio_draft_saved', 'Saved')
                  }
                />
              )}
              {driveSaveStatus === 'FAILED' && (
                <StatusPill status="amber" label={t('studio_drive_snapshot_failed', 'Drive sync needs attention')} />
              )}
              {(driveSaveStatus === 'PENDING' || driveSaveStatus === 'PROJECTING') && (
                <StatusPill status="amber" label={t('studio_drive_snapshot_pending', 'Drive sync pending')} />
              )}
              {driveSaveStatus === 'READY' && (
                <StatusPill status="green" label={t('studio_drive_snapshot_ready', 'Saved to Drive')} />
              )}
              {textDraft?.captionProvenance && !draftDirty && (
                <StatusPill status="green" label={textDraft.captionProvenance.origin === 'AI'
                  ? t('studio_caption_origin_ai', 'AI caption · {{model}}', { model: textDraft.captionProvenance.model })
                  : t('studio_caption_origin_hybrid', 'AI caption edited by a person · {{model}}', { model: textDraft.captionProvenance.model })} />
              )}
            </div>
            <div className="flex items-center gap-[6px]">
              <Button secondary={previewMode} onClick={() => setPreviewMode(false)}>
                {t('studio_edit_mode', 'Editor')}
              </Button>
              <Button secondary={!previewMode} onClick={() => setPreviewMode(true)}>
                {textDraftMode ? t('preview', 'Preview') : t('studio_preview_mode', 'Channel Preview')}
              </Button>
            </div>
          </div>

          {loadingDraft ? (
            <div className="h-[260px] animate-pulse rounded-[10px] border border-newTableBorder bg-newBgColor" />
          ) : !previewMode ? (
            <>
              <textarea
                rows={13}
                value={canvasContent}
                readOnly={readOnlyNativePost || busyAction === 'save'}
                onChange={(e) => {
                  setCanvasContent(e.target.value);
                  markDirty();
                }}
                placeholder={t(
                  'studio_canvas_placeholder',
                  'Draft your post here, or use the AI Assistant panel on the right to generate brand-aligned copy...',
                )}
                className="w-full flex-1 rounded-[10px] border border-newTableBorder bg-newBgColor p-[14px] text-[14px] leading-relaxed text-textColor outline-hidden focus:border-btnPrimary"
              />
              <div className="flex flex-wrap items-center justify-between gap-[8px] text-[12px] text-newTableText">
                <span>
                  {canvasContent.length} {t('studio_characters', 'characters')}
                </span>
                <div className="flex items-center gap-[8px]">
                  {previousCanvasContent !== null && (
                    <Button secondary onClick={handleUndoRefinement}>
                      {t('studio_undo_refinement', 'Undo AI Edit')}
                    </Button>
                  )}
                  <Button secondary onClick={mediaPicker.open} disabled={busyAction !== null || !canSaveDraft || draftUnavailable}>
                    {t('studio_attach_media', 'Attach Media')}
                  </Button>
                </div>
              </div>
            </>
          ) : (
            <div className="flex flex-col gap-[12px] rounded-[12px] border border-newTableBorder bg-newBgColor p-[16px]">
              {!textDraftMode && <div className="flex items-center gap-[10px]">
                <div className="flex h-[36px] w-[36px] items-center justify-center rounded-full bg-btnPrimary/15 text-[13px] font-[700] text-btnPrimaryAccent">
                  {(activeIntegration?.name || 'FB').slice(0, 2).toUpperCase()}
                </div>
                <div>
                  <div className="text-[13px] font-[600]">
                    {activeIntegration?.name || t('studio_preview_page', 'Target Page')}
                  </div>
                  <div className="text-[11px] text-newTableText">
                    {activeIntegration?.identifier || 'facebook'} ·{' '}
                    {t('studio_draft_preview', 'Draft Preview')}
                  </div>
                </div>
              </div>}
              <p className="text-[14px] leading-relaxed whitespace-pre-line text-textColor">
                {canvasContent ||
                  t('studio_preview_empty', 'Your formatted social post preview will appear here.')}
              </p>
              {attachedMedia.length > 0 && (
                <div className="grid grid-cols-2 gap-[8px]">
                  {attachedMedia.map((m) =>
                    (m.kind === 'video' || m.mime?.startsWith('video/') || isVideoMedia(m.path)) ? (
                      <video
                        key={m.id}
                        src={m.path}
                        controls
                        preload="metadata"
                        className="h-[140px] w-full rounded-[8px] border border-newTableBorder bg-black/80 object-contain"
                      />
                    ) : (
                      <img
                        key={m.id}
                        src={m.path}
                        alt={m.name}
                        className="h-[140px] w-full rounded-[8px] border border-newTableBorder object-cover"
                      />
                    ),
                  )}
                </div>
              )}
            </div>
          )}

          {attachedMedia.length > 0 && (
            <div className="flex flex-wrap gap-[8px] border-t border-newTableBorder pt-[10px]">
              {attachedMedia.map((m, index) => (
                <div
                  key={m.id}
                  className="flex items-center gap-[8px] rounded-[8px] border border-newTableBorder bg-newBgColor px-[8px] py-[4px] text-[12px]"
                >
                  <span className="max-w-[140px] truncate">{m.name}</span>
                  {textDraftMode && attachedMedia.length > 1 && (
                    <>
                      <button
                        type="button"
                        aria-label={t('move_up', 'Move up') + ' ' + m.name}
                        disabled={index === 0 || busyAction !== null}
                        onClick={() => moveAttachment(index, -1)}
                        className="disabled:opacity-40"
                      >↑</button>
                      <button
                        type="button"
                        aria-label={t('move_down', 'Move down') + ' ' + m.name}
                        disabled={index === attachedMedia.length - 1 || busyAction !== null}
                        onClick={() => moveAttachment(index, 1)}
                        className="disabled:opacity-40"
                      >↓</button>
                    </>
                  )}
                  <button
                    type="button"
                    aria-label={t('remove', 'Remove') + ' ' + m.name}
                    disabled={busyAction !== null}
                    onClick={() => {
                      setAttachedMedia((prev) => prev.filter((x) => x.id !== m.id));
                      markDirty();
                    }}
                    className="text-dangerText hover:underline"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}

          {draftPostId && (
            <div className="flex flex-wrap items-center justify-between gap-[8px] rounded-[10px] border border-positive/35 bg-positive/10 px-[12px] py-[8px] text-[12px] text-positive">
              <span>
                {draftDirty
                  ? t(
                      'studio_draft_dirty_notice',
                      'Draft linked to native post — save or submit to sync your latest edits.',
                    )
                  : t('studio_last_saved_draft', 'Native draft persisted (updates in place on save).')}
              </span>
              <Link href="/approvals" className="font-[600] underline">
                {t('studio_open_approvals', 'Open Approval Center →')}
              </Link>
            </div>
          )}
        </section>

        {marketingCore && textDraftMode && <CoreAiPanel
          draft={textDraft}
          content={canvasContent}
          brandId={brandId}
          disabled={!canSaveDraft || draftUnavailable || loadingDraft || busyAction !== null}
          dirty={draftDirty}
          captionRework={captionRework?.selectedReviewId ? {
            slotId: captionRework.id, reviewId: captionRework.selectedReviewId,
            reason: captionFeedback.data?.items.find(({ id }) => id === captionRework.selectedReviewId)?.reason,
          } : undefined}
          imageRework={imageRework?.selectedReviewId ? {
            slotId: imageRework.id, reviewId: imageRework.selectedReviewId,
            reason: captionFeedback.data?.items.find(({ id }) => id === imageRework.selectedReviewId)?.reason,
          } : undefined}
          onSaveDraft={() => handleSaveDraft()}
          onApply={(text, aiExecutionId) => handleSaveDraft({ text, aiExecutionId })}
          onAttach={(file) => {
            const media = file.path.startsWith('/files/drive-uploads/originals/')
              ? { ...file, path: (backendUrl || '').replace(/\/$/, '') + file.path }
              : file;
            setAttachedMedia((previous) => previous.some(({ id }) => id === file.id) ? previous : [...previous, media]);
            markDirty();
          }}
        />}

        {/* Panel 3: AI Assistant Panel (Gemini-style contextual sidebar) */}
        {!marketingCore && <section className="xl:col-span-3 flex flex-col gap-[12px] rounded-[16px] border border-newTableBorder bg-newBgColorInner p-[16px]">
          <div className="flex items-center justify-between gap-[8px]">
            <h2 className="text-[14px] font-[600]">
              {t('studio_ai_panel', 'AI Assistant')}
            </h2>
            {selectedBrand ? (
              <span className="rounded-full bg-ai/15 px-[8px] py-[2px] text-[11px] font-[600] text-aiAccent truncate max-w-[130px]">
                {selectedBrand.name}
              </span>
            ) : (
              <span className="rounded-full border border-newTableBorder px-[8px] py-[2px] text-[11px] font-[500] text-newTableText">
                {language.toUpperCase()}
              </span>
            )}
          </div>

          <Button
            loading={busyAction === 'generate'}
            disabled={!canSaveDraft || draftUnavailable || !selectedResearchItem || aiActive === false || busyAction !== null}
            onClick={() => handleGenerateFromResearch()}
          >
            {canvasContent.trim()
              ? t('studio_regenerate_from_research', 'Regenerate from Research (Replaces Draft)')
              : t('studio_generate_from_research', 'Generate Original Brand Draft')}
          </Button>

          <div className="flex flex-col gap-[6px]">
            <div className="text-[11px] font-[600] uppercase tracking-wider text-newTableText">
              {t('studio_refine_current_draft', 'Refine Current Draft')}
            </div>
            <div className="grid grid-cols-1 gap-[6px] sm:grid-cols-2">
              {quickAiPresets.map((preset) => (
                <button
                  key={preset.key}
                  type="button"
                  disabled={!canvasContent.trim() || aiActive === false || busyAction !== null}
                  onClick={() => handleRefineCurrentDraft(preset.instruction, preset.key)}
                  className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-start text-[12px] font-[500] text-textColor hover:border-ai/50 hover:bg-ai/10 disabled:opacity-50 transition-colors"
                >
                  {busyAction === `refine-${preset.key}` ? '...' : preset.label}
                </button>
              ))}
            </div>
          </div>

          {selectedResearchItem ? (
            <div className="flex flex-col gap-[8px] rounded-[10px] border border-newTableBorder bg-newBgColor p-[12px] text-[12px]">
              <div className="flex items-center justify-between gap-[8px]">
                <span className="font-[600] text-textColor truncate">
                  {selectedResearchItem.authorName || selectedResearchItem.platform}
                </span>
                {selectedResearchItem.aiOverallScore !== null &&
                  selectedResearchItem.aiOverallScore !== undefined && (
                    <span className="rounded-[6px] bg-ai/15 px-[7px] py-[2px] text-[11px] font-[600] text-aiAccent">
                      AI {selectedResearchItem.aiOverallScore}/100
                    </span>
                  )}
              </div>
              {selectedResearchItem.aiSummary && (
                <div>
                  <strong className="text-newTableText">
                    {t('competitors_ai_summary', 'AI Summary')}:
                  </strong>{' '}
                  {selectedResearchItem.aiSummary}
                </div>
              )}
              {selectedResearchItem.aiContentAngle && (
                <div>
                  <strong className="text-newTableText">
                    {t('competitors_content_angle', 'Recommended Angle')}:
                  </strong>{' '}
                  {selectedResearchItem.aiContentAngle}
                </div>
              )}
              {selectedResearchItem.aiHookIdea && (
                <div>
                  <strong className="text-newTableText">
                    {t('competitors_hook_idea', 'Hook Idea')}:
                  </strong>{' '}
                  {selectedResearchItem.aiHookIdea}
                </div>
              )}
              <p className="text-newTableText line-clamp-4 whitespace-pre-line border-t border-newTableBorder pt-[6px]">
                {selectedResearchItem.content}
              </p>
            </div>
          ) : (
            <div className="rounded-[10px] border border-dashed border-newTableBorder bg-newBgColor/60 p-[14px] text-[12px] text-newTableText">
              {t(
                'studio_select_ref_hint',
                'Choose a competitor item in the Context Panel (or open directly from Market Intelligence) to see AI insights and generate grounded original posts.',
              )}
            </div>
          )}
        </section>}
      </div>
      {marketingCore && textDraft && !draftUnavailable && (
        <>
          <DraftReviewPanel
            key={textDraft.id}
            draft={textDraft}
            dirty={draftDirty || busyAction !== null}
            attachments={attachedMedia.map(({ id, name, mime, kind }) => ({
              id, name, mime: mime || (kind === 'video' ? 'video/' : 'image/'),
            }))}
          />
          <DraftVersionsPanel
            key={textDraft.id}
            draft={textDraft}
            content={canvasContent}
            canRestore={canSaveDraft && !draftDirty && busyAction === null}
            onRestore={(version) => {
              restoredCaption.current = { draftId: textDraft.id, revision: version.revision, content: version.content };
              setCanvasContent(version.content);
              setBrandId(version.brandId ?? '');
              setTextDraft({ ...textDraft, campaignId: version.campaignId });
              setAttachedMedia(version.attachments.map((file) => ({
                id: file.fileId,
                name: file.name,
                path: (backendUrl || '').replace(/\/$/, '') + (file.path.includes('?inline=1') ? file.path : file.path + '?inline=1'),
                mime: file.mime,
              })));
              markDirty();
            }}
          />
        </>
      )}
    </div>
  );
};
