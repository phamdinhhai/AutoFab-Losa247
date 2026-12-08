'use client';

import { FC, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useFetch } from '@postmill-ai/helpers/utils/custom.fetch';
import { Button } from '@postmill-ai/react/form/button';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';
import { useToaster } from '@postmill-ai/react/toaster/toaster';
import { PageHeader } from '@postmill-ai/frontend/components/ui/page-header';
import { StatusPill } from '@postmill-ai/frontend/components/ui/data-table';
import { useMediaPicker } from '@postmill-ai/frontend/components/media-tools/use-media-picker';
import { useAiActive } from '@postmill-ai/frontend/components/layout/use-ai-active';
import {
  useBrandsForCompetitors,
  useCompetitorItems,
  useIntegrationsForCompetitors,
} from '@postmill-ai/frontend/components/competitors/use-competitors';

interface AttachedMedia {
  id: string;
  name: string;
  path: string;
}

export const AiContentStudioComponent: FC = () => {
  const t = useT();
  const fetch = useFetch();
  const toaster = useToaster();
  const searchParams = useSearchParams();
  const aiActive = useAiActive();

  const { data: brands } = useBrandsForCompetitors();
  const { data: integrationsData } = useIntegrationsForCompetitors();
  const { data: competitorData, mutate: mutateCompetitors } = useCompetitorItems(
    'sortBy=score&limit=25',
  );

  const integrations = useMemo(
    () => (integrationsData?.integrations || []).filter((i) => !i.disabled),
    [integrationsData],
  );
  const researchItems = useMemo(
    () => competitorData?.items || [],
    [competitorData],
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

  // Center Content Canvas state
  const [canvasContent, setCanvasContent] = useState('');
  const [attachedMedia, setAttachedMedia] = useState<AttachedMedia[]>([]);
  const [previewMode, setPreviewMode] = useState(false);

  // Action states
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [lastSavedPostId, setLastSavedPostId] = useState<string | null>(null);

  useEffect(() => {
    const fromQuery = searchParams.get('itemId');
    if (fromQuery) {
      setSelectedItemId(fromQuery);
    }
  }, [searchParams]);

  const selectedResearchItem = useMemo(
    () => researchItems.find((i) => i.id === selectedItemId) || null,
    [researchItems, selectedItemId],
  );

  const activeIntegration = useMemo(
    () => integrations.find((i) => i.id === integrationId) || integrations[0] || null,
    [integrations, integrationId],
  );

  const mediaPicker = useMediaPicker({
    title: t('studio_pick_media', 'Select Media for Post'),
    kinds: ['image', 'video'],
    requireFile: true,
    onSelect: (item: any) => {
      const path = item?.path || item?.url;
      if (!path) return;
      setAttachedMedia((prev) => [
        ...prev,
        {
          id: item.fileId || item.id || `${Date.now()}`,
          name: item.name || 'media',
          path,
        },
      ]);
    },
  });

  const handleGenerateFromResearch = async (extraInstructionOverride?: string) => {
    if (!selectedResearchItem) {
      toaster.show(
        t(
          'studio_select_research_first',
          'Select a competitor research reference on the left panel first.',
        ),
        'warning',
      );
      return;
    }
    if (!activeIntegration) {
      toaster.show(
        t('competitor_select_channel', 'Connect and select at least one target channel first.'),
        'warning',
      );
      return;
    }

    setBusyAction('generate');
    try {
      const combinedInstructions = [objective.trim(), extraInstructionOverride?.trim()]
        .filter(Boolean)
        .join('\n');

      const res = await fetch(
        `/competitors/items/${selectedResearchItem.id}/generate-draft`,
        {
          method: 'POST',
          body: JSON.stringify({
            integrationIds: [activeIntegration.id],
            brandId: brandId || undefined,
            language,
            format,
            tone: tone.trim() || undefined,
            extraInstructions: combinedInstructions || undefined,
            generateMedia,
            forceRegenerate: Boolean(selectedResearchItem.generatedPostId),
          }),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.message || 'AI draft generation failed');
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
        setLastSavedPostId(data.generatedPostId);
      }
      await mutateCompetitors();
      toaster.show(
        t(
          'studio_generated_saved_ok',
          'AI generated brand-aligned content and saved a native draft in Approval Center.',
        ),
        'success',
      );
    } catch (err: any) {
      toaster.show(err?.message || 'AI generation failed', 'warning');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveNativeDraft = async () => {
    if (!canvasContent.trim()) {
      toaster.show(t('studio_empty_canvas', 'Write or generate content before saving.'), 'warning');
      return;
    }
    if (!activeIntegration) {
      toaster.show(
        t('competitor_select_channel', 'Connect and select at least one target channel first.'),
        'warning',
      );
      return;
    }

    setBusyAction('save');
    try {
      const uid = () => Math.random().toString(36).slice(2, 12);
      const res = await fetch('/posts', {
        method: 'POST',
        body: JSON.stringify({
          type: 'draft',
          date: new Date(Date.now() + 3_600_000).toISOString(),
          order: uid(),
          shortLink: false,
          brandId: brandId || undefined,
          competitorItemId: selectedResearchItem?.id || undefined,
          tags: [],
          posts: [
            {
              type: 'draft',
              integration: { id: activeIntegration.id },
              group: uid(),
              settings: { __type: activeIntegration.providerIdentifier },
              value: [
                {
                  id: uid(),
                  delay: 0,
                  content: canvasContent,
                  image: attachedMedia.map((m) => ({
                    id: m.id,
                    name: m.name,
                    path: m.path,
                  })),
                },
              ],
            },
          ],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.message || 'Could not save draft');
      }
      const createdId = Array.isArray(data) ? data[0]?.postId : data?.postId;
      if (createdId) {
        await fetch(`/posts/${createdId}/submit-approval`, { method: 'POST' }).catch(
          () => {},
        );
        setLastSavedPostId(createdId);
      }
      toaster.show(
        t(
          'studio_draft_submitted_ok',
          'Saved native draft and submitted to Approval Center.',
        ),
        'success',
      );
    } catch (err: any) {
      toaster.show(err?.message || 'Save draft failed', 'warning');
    } finally {
      setBusyAction(null);
    }
  };

  const quickAiPresets = [
    {
      key: 'hooks',
      label: t('studio_preset_hooks', 'Create 3 Strong Hooks'),
      instruction:
        'Start with a scroll-stopping hook tailored for Facebook feed readers and propose 2 alternate opening angles at the end.',
    },
    {
      key: 'shorten',
      label: t('studio_preset_shorten', 'Short & Punchy'),
      instruction:
        'Keep the post concise (under 110 words), scannable bullet points, strong CTA.',
    },
    {
      key: 'story',
      label: t('studio_preset_story', 'Storytelling Tone'),
      instruction:
        'Use a relatable storytelling structure (problem -> insight -> actionable tip -> CTA).',
    },
    {
      key: 'cta',
      label: t('studio_preset_cta', 'High-Conversion CTA'),
      instruction:
        'Emphasize a clear, natural Vietnamese call-to-action that invites comments and saves.',
    },
  ];

  return (
    <div className="flex flex-col gap-[16px] p-[16px] lg:p-[24px] text-textColor">
      {mediaPicker.element}

      <PageHeader
        title={t('nav_ai_studio', 'AI Content Studio')}
        description={t(
          'studio_description',
          'Compose original, brand-aligned posts from competitor research, preview for your target channel, and submit native drafts directly to Approval Center.',
        )}
        action={
          <div className="flex flex-wrap items-center gap-[8px]">
            <Link
              href="/media/designer"
              className="inline-flex h-[36px] items-center rounded-[8px] border border-newTableBorder bg-newBgColorInner px-[12px] text-[13px] font-[500] text-textColor hover:bg-boxHover"
            >
              {t('designer', 'Creative Designer')}
            </Link>
            <Button
              loading={busyAction === 'save'}
              onClick={handleSaveNativeDraft}
            >
              {t('studio_save_submit_draft', 'Save Draft & Submit for Approval')}
            </Button>
          </div>
        }
      />

      {aiActive === false && (
        <div className="flex flex-wrap items-center justify-between gap-[10px] rounded-[12px] border border-priorityMedium/40 bg-priorityMedium/10 px-[16px] py-[12px] text-[13px]">
          <span>
            {t(
              'studio_ai_unconfigured',
              'No AI provider is active for this workspace yet. You can write and save native drafts manually, or configure an AI provider to unlock one-click AI generation.',
            )}
          </span>
          <Link
            href="/settings"
            className="font-[600] text-btnPrimaryAccent underline"
          >
            {t('studio_configure_ai', 'Configure AI Provider')}
          </Link>
        </div>
      )}

      <div className="grid grid-cols-1 gap-[16px] xl:grid-cols-12">
        {/* Panel 1: Context Panel */}
        <section className="xl:col-span-3 flex flex-col gap-[12px] rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[16px]">
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] font-[600]">
              {t('studio_context_panel', '1. Context & Strategy')}
            </h2>
            <StatusPill status="blue" label={language.toUpperCase()} />
          </div>

          <div className="flex flex-col gap-[10px] text-[13px]">
            <label className="flex flex-col gap-[4px]">
              <span className="text-[12px] font-[500] text-newTableText">
                {t('studio_brand_voice', 'Brand Voice & Knowledge')}
              </span>
              <select
                value={brandId}
                onChange={(e) => setBrandId(e.target.value)}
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

            <label className="flex flex-col gap-[4px]">
              <span className="text-[12px] font-[500] text-newTableText">
                {t('studio_target_channel', 'Target Channel')}
              </span>
              <select
                value={integrationId}
                onChange={(e) => setIntegrationId(e.target.value)}
                className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-[13px] text-textColor"
              >
                {integrations.length === 0 ? (
                  <option value="">{t('competitors_no_channels', 'No connected channel')}</option>
                ) : (
                  integrations.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name} ({i.providerIdentifier})
                    </option>
                  ))
                )}
              </select>
            </label>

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
            </label>

            <div className="grid grid-cols-2 gap-[8px]">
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
                placeholder={t(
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
            </label>
          </div>
        </section>

        {/* Panel 2: Content Canvas */}
        <section className="xl:col-span-5 flex flex-col gap-[12px] rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[16px]">
          <div className="flex items-center justify-between gap-[8px]">
            <h2 className="text-[14px] font-[600]">
              {t('studio_content_canvas', '2. Content Canvas')}
            </h2>
            <div className="flex items-center gap-[6px]">
              <Button
                secondary={previewMode}
                onClick={() => setPreviewMode(false)}
              >
                {t('studio_edit_mode', 'Editor')}
              </Button>
              <Button
                secondary={!previewMode}
                onClick={() => setPreviewMode(true)}
              >
                {t('studio_preview_mode', 'Channel Preview')}
              </Button>
            </div>
          </div>

          {!previewMode ? (
            <>
              <textarea
                rows={13}
                value={canvasContent}
                onChange={(e) => setCanvasContent(e.target.value)}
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
                  <Button secondary onClick={mediaPicker.open}>
                    {t('studio_attach_media', 'Attach Media')}
                  </Button>
                </div>
              </div>
            </>
          ) : (
            <div className="flex flex-col gap-[12px] rounded-[12px] border border-newTableBorder bg-newBgColor p-[16px]">
              <div className="flex items-center gap-[10px]">
                <div className="flex h-[36px] w-[36px] items-center justify-center rounded-full bg-btnPrimary/15 text-[13px] font-[700] text-btnPrimaryAccent">
                  {(activeIntegration?.name || 'FB').slice(0, 2).toUpperCase()}
                </div>
                <div>
                  <div className="text-[13px] font-[600]">
                    {activeIntegration?.name || t('studio_preview_page', 'Target Page')}
                  </div>
                  <div className="text-[11px] text-newTableText">
                    {activeIntegration?.providerIdentifier || 'facebook'} · {t('studio_draft_preview', 'Draft Preview')}
                  </div>
                </div>
              </div>
              <p className="text-[14px] leading-relaxed whitespace-pre-line text-textColor">
                {canvasContent || t('studio_preview_empty', 'Your formatted social post preview will appear here.')}
              </p>
              {attachedMedia.length > 0 && (
                <div className="grid grid-cols-2 gap-[8px]">
                  {attachedMedia.map((m) => (
                    <img
                      key={m.id}
                      src={m.path}
                      alt={m.name}
                      className="h-[140px] w-full rounded-[8px] border border-newTableBorder object-cover"
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          {attachedMedia.length > 0 && (
            <div className="flex flex-wrap gap-[8px] border-t border-newTableBorder pt-[10px]">
              {attachedMedia.map((m) => (
                <div
                  key={m.id}
                  className="flex items-center gap-[8px] rounded-[8px] border border-newTableBorder bg-newBgColor px-[8px] py-[4px] text-[12px]"
                >
                  <span className="max-w-[140px] truncate">{m.name}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setAttachedMedia((prev) => prev.filter((x) => x.id !== m.id))
                    }
                    className="text-dangerText hover:underline"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}

          {lastSavedPostId && (
            <div className="flex flex-wrap items-center justify-between gap-[8px] rounded-[10px] border border-positive/35 bg-positive/10 px-[12px] py-[8px] text-[12px] text-positive">
              <span>
                {t('studio_last_saved_draft', 'Native draft saved and queued for approval.')}
              </span>
              <Link href="/approvals" className="font-[600] underline">
                {t('studio_open_approvals', 'Open Approval Center →')}
              </Link>
            </div>
          )}
        </section>

        {/* Panel 3: AI Assistant Panel */}
        <section className="xl:col-span-4 flex flex-col gap-[12px] rounded-[12px] border border-newTableBorder bg-newBgColorInner p-[16px]">
          <div className="flex items-center justify-between gap-[8px]">
            <h2 className="text-[14px] font-[600]">
              {t('studio_ai_panel', '3. AI Marketing Assistant')}
            </h2>
            <span className="rounded-[6px] bg-ai/15 px-[8px] py-[2px] text-[11px] font-[600] text-aiAccent">
              {t('studio_brand_grounded', 'Brand-Grounded')}
            </span>
          </div>

          <Button
            loading={busyAction === 'generate'}
            disabled={!selectedResearchItem}
            onClick={() => handleGenerateFromResearch()}
          >
            {t('studio_generate_from_research', 'Generate Original Brand Draft')}
          </Button>

          <div className="flex flex-col gap-[6px]">
            <div className="text-[11px] font-[600] uppercase tracking-wider text-newTableText">
              {t('studio_quick_refinements', 'Quick AI Presets')}
            </div>
            <div className="grid grid-cols-1 gap-[6px] sm:grid-cols-2">
              {quickAiPresets.map((preset) => (
                <button
                  key={preset.key}
                  type="button"
                  disabled={!selectedResearchItem || busyAction !== null}
                  onClick={() => handleGenerateFromResearch(preset.instruction)}
                  className="rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] py-[8px] text-start text-[12px] font-[500] text-textColor hover:border-ai/50 hover:bg-ai/10 disabled:opacity-50 transition-colors"
                >
                  {preset.label}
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
        </section>
      </div>
    </div>
  );
};
