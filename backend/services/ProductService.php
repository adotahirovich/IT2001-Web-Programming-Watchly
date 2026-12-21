<?php
declare(strict_types=1);

require_once __DIR__ . '/BaseService.php';
require_once __DIR__ . '/../dao/ProductDao.php';

final class ProductService extends BaseService
{
    public function __construct(PDO $pdo)
    {
        parent::__construct(new ProductDao($pdo));
    }

    protected function authorizeList(?array $actor): void
    {
    }

    protected function authorizeCreate(?array $actor): void
    {
        $this->requireAdmin($actor);
    }

    protected function authorizeUpdate(array $row, ?array $actor): void
    {
        $this->requireAdmin($actor);
    }

    protected function authorizeDelete(array $row, ?array $actor): void
    {
        $this->requireAdmin($actor);
    }

    protected function canRead(array $row, ?array $actor): bool
    {
        return true;
    }

    protected function normalizeCreate(array $input, ?array $actor): array
    {
        $this->rejectUnknownFields($input, ['name', 'category', 'price', 'stock', 'image_url']);
        $data = [
            'name' => $this->requiredText($input, 'name', 150),
            'category' => $this->category($input),
            'price' => $this->nonNegativeNumber($input, 'price'),
            'stock' => isset($input['stock']) ? $this->nonNegativeInteger($input, 'stock') : 0,
            'image_url' => $this->imageUrl($input),
        ];

        return $data;
    }

    protected function normalizeUpdate(array $input, ?array $actor, array $row): array
    {
        $this->rejectUnknownFields($input, ['name', 'category', 'price', 'stock', 'image_url']);
        $data = [];
        if (array_key_exists('name', $input)) {
            $data['name'] = $this->requiredText($input, 'name', 150);
        }
        if (array_key_exists('category', $input)) {
            $data['category'] = $this->category($input);
        }
        if (array_key_exists('price', $input)) {
            $data['price'] = $this->nonNegativeNumber($input, 'price');
        }
        if (array_key_exists('stock', $input)) {
            $data['stock'] = $this->nonNegativeInteger($input, 'stock');
        }
        if (array_key_exists('image_url', $input)) {
            $data['image_url'] = $this->imageUrl($input);
        }

        return $data;
    }

    private function category(array $input): string
    {
        $category = $this->requiredText($input, 'category', 50);
        if (!in_array($category, ['Satovi', 'Nakit'], true)) {
            throw new ApiException('Category must be Satovi or Nakit.', 400);
        }

        return $category;
    }

    private function imageUrl(array $input): string
    {
        $imageUrl = $input['image_url'] ?? '';
        if (!is_string($imageUrl)) {
            throw new ApiException('image_url must be a string.', 400);
        }

        $imageUrl = trim($imageUrl);
        if ($imageUrl === '') {
            return '';
        }
        if (strlen($imageUrl) > 500 || !filter_var($imageUrl, FILTER_VALIDATE_URL)) {
            throw new ApiException('Image URL must be a valid URL with at most 500 characters.', 400);
        }

        $scheme = strtolower((string) parse_url($imageUrl, PHP_URL_SCHEME));
        if (!in_array($scheme, ['http', 'https'], true)) {
            throw new ApiException('Image URL must use http or https.', 400);
        }

        return $imageUrl;
    }

    private function nonNegativeInteger(array $input, string $field): int
    {
        $value = filter_var($input[$field] ?? null, FILTER_VALIDATE_INT);
        if ($value === false || $value < 0) {
            throw new ApiException($field . ' must be a non-negative integer.', 400);
        }

        return $value;
    }
}
