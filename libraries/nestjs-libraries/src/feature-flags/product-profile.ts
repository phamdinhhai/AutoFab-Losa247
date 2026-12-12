import { ForbiddenException } from '@nestjs/common';

const marketingCoreRestrictions = {
  designer_bulk_create: 'Marketing Core đã tắt tạo thiết kế hàng loạt.',
  designer_edit: 'Marketing Core chỉ lưu trữ và phân phối các tệp media đã hoàn chỉnh.',
  designer_public_share: 'Marketing Core đã tắt chia sẻ công khai thiết kế.',
  provider_studio_generate: 'Các studio của nhà cung cấp không nhận yêu cầu tạo mới trong Marketing Core.',
  provider_studio_catalog: 'Danh mục studio của nhà cung cấp đã tắt trong Marketing Core.',
  ai_designer: 'AI Designer đã tắt trong Marketing Core.',
  media_transform: 'Marketing Core đã tắt tác vụ chỉnh sửa media.',
  media_audio_video: 'Marketing Core đã tắt tác vụ tạo và xử lý âm thanh hoặc video.',
  storage_provider_migration: 'Di chuyển byte giữa các kho lưu trữ đang tắt trong Marketing Core.',
  legacy_api_upload: 'Tải tệp gốc qua Thư viện nội dung trong Marketing Core.',
  excluded_connector: 'Nh? cung c?p n?y ch?a m? trong Marketing Core.',
  legacy_text_generation: 'Tạo nội dung bằng AI đang chờ xác minh cấu hình và ngân sách.',
  native_publication: 'Đăng tự động đang chờ xác minh đích đăng, phê duyệt và biên nhận.',
  social_comment_send: 'Gửi bình luận tự động đang chờ xác minh quyền và biên nhận.',
  legacy_image_generation: 'Luồng tạo ảnh này đã tắt. Marketing Core cần xác minh cấu hình và ngân sách trước khi tạo ảnh.',
  stock_marketplace: 'Kho media có sẵn đã tắt trong Marketing Core.',
  template_marketplace: 'Kho mẫu thiết kế đã tắt trong Marketing Core.',
  standalone_agent: 'Tác nhân độc lập và MCP đã tắt trong Marketing Core.',
  comms_bot: 'Trợ lý trên ứng dụng trò chuyện đã tắt trong Marketing Core.',
  autopost: 'Tự động soạn và đăng bài từ nguồn đã tắt trong Marketing Core.',
  commercial_billing: 'Thanh toán thương mại đã tắt trong Marketing Core.',
  federation: 'Liên kết giữa máy chủ đã tắt trong Marketing Core.',
  campaign_report_pdf: 'Có thể tải báo cáo chiến dịch dưới dạng CSV trong Marketing Core.',
  public_broadcast: 'Phát hành nội dung công khai đã tắt trong Marketing Core.',
} as const;

export type ProductCapability = keyof typeof marketingCoreRestrictions;
export type ProductProfile = 'MARKETING_CORE' | 'LEGACY';

export function getProductProfile(env: NodeJS.ProcessEnv = process.env): ProductProfile {
  const { PRODUCT_PROFILE: configured, NODE_ENV: nodeEnv } = env;
  if (configured === 'MARKETING_CORE') return configured;
  if (configured === undefined) return nodeEnv === 'production' ? 'MARKETING_CORE' : 'LEGACY';
  if (configured === 'LEGACY' && nodeEnv !== 'production') return configured;
  throw new Error('Invalid PRODUCT_PROFILE. Production permits only MARKETING_CORE.');
}

export function isMarketingCore(): boolean {
  return getProductProfile() === 'MARKETING_CORE';
}

export function assertProductCapability(capability: ProductCapability): void {
  if (isMarketingCore()) {
    throw new ForbiddenException({
      statusCode: 403,
      code: 'PRODUCT_CAPABILITY_DISABLED',
      capability,
      message: marketingCoreRestrictions[capability],
    });
  }
}

export function isProductProviderVisible(domain: string, identifier: string): boolean {
  if (!isMarketingCore()) return true;

  switch (domain) {
    case 'ai':
      return identifier === 'openrouter';
    case 'social':
      return identifier === 'facebook';
    case 'storage':
    case 'auth':
    case 'email':
      return true;
    default:
      return false;
  }
}

export function assertProductProvider(domain: string, identifier: string): void {
  if (!isProductProviderVisible(domain, identifier)) {
    assertProductCapability('excluded_connector');
  }
}
