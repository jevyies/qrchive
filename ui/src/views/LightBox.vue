<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { downloadMediaFile } from '@/utils/media'
import { isVideoUrl } from '@/stores/eventVault'

const props = defineProps({
    isOpen: {
        type: Boolean,
        default: false,
    },
    modelValue: {
        type: Boolean,
        default: false,
    },
    items: {
        type: Array,
        default: () => [],
    },
    initialIndex: {
        type: Number,
        default: 0,
    },
    showLike: {
        type: Boolean,
        default: true,
    },
    loop: {
        type: Boolean,
        default: false,
    },
    canDelete: {
        type: Boolean,
        default: false,
    },
    canDownload: {
        type: Boolean,
        default: false,
    },
})

const emit = defineEmits([
    'update:isOpen',
    'update:modelValue',
    'close',
    'like',
    'change',
    'delete',
    'download',
])

const isVisible = computed(() => Boolean(props.isOpen || props.modelValue))
const currentIndex = ref(props.initialIndex || 0)

const canGoNext = computed(() => {
    if (!props.items || props.items.length <= 1) return false
    if (props.loop) return true
    return currentIndex.value < props.items.length - 1
})

const canGoPrev = computed(() => {
    if (!props.items || props.items.length <= 1) return false
    if (props.loop) return true
    return currentIndex.value > 0
})

watch(
    () => props.initialIndex,
    (newVal) => {
        currentIndex.value = Math.max(0, Math.min(newVal || 0, Math.max(0, props.items.length - 1)))
    }
)

watch(
    () => props.items?.length,
    (len) => {
        if (!len) {
            currentIndex.value = 0
        } else if (currentIndex.value >= len) {
            currentIndex.value = len - 1
        }
    }
)

watch(isVisible, (val) => {
    if (val) {
        currentIndex.value = Math.max(0, Math.min(props.initialIndex || 0, Math.max(0, props.items.length - 1)))
        dragOffset.value = 0
        if (typeof window !== 'undefined') {
            window.addEventListener('keydown', handleKeyDown)
        }
    } else {
        if (typeof window !== 'undefined') {
            window.removeEventListener('keydown', handleKeyDown)
        }
    }
})

const activeLightbox = computed(() => {
    if (!isVisible.value || !props.items || props.items.length === 0) return null
    return props.items[currentIndex.value] || null
})

// Normalized item properties with robust fallbacks
const activeAuthor = computed(() => {
    if (!activeLightbox.value) return 'Guest'
    return activeLightbox.value.guest || activeLightbox.value.uploadedBy || 'Guest'
})

const activeTime = computed(() => {
    if (!activeLightbox.value) return 'Just now'
    return activeLightbox.value.time || activeLightbox.value.uploadedAt || 'Just now'
})

const activeTitle = computed(() => {
    if (!activeLightbox.value) return 'Captured Moment'
    return activeLightbox.value.title || activeLightbox.value.fileName || 'Captured Moment'
})

const activeCategory = computed(() => {
    if (!activeLightbox.value) return 'Reception'
    return activeLightbox.value.categoryLabel || activeLightbox.value.category || 'Reception'
})

const activeImageSrc = computed(() => {
    if (!activeLightbox.value) return ''
    return activeLightbox.value.fullUrl || activeLightbox.value.url || activeLightbox.value.image || ''
})

const isActiveVideo = computed(() => {
    if (!activeLightbox.value) return false
    if (activeLightbox.value.isVideo || activeLightbox.value.type === 'video') return true
    const candidates = [
        activeLightbox.value.videoUrl,
        activeLightbox.value.fullUrl,
        activeLightbox.value.url,
        activeLightbox.value.fileName,
        activeImageSrc.value,
    ]
    if (candidates.some((c) => isVideoUrl(c))) return true
    return String(activeLightbox.value.mimeType || '').toLowerCase().startsWith('video/')
})

const activeVideoSrc = computed(() => {
    if (!activeLightbox.value) return ''
    return activeLightbox.value.videoUrl || activeLightbox.value.fullUrl || activeLightbox.value.url || activeImageSrc.value
})

const activeVideoSources = computed(() => {
    const src = activeVideoSrc.value
    if (!src) return []
    const cleanLower = src.split('#')[0].split('?')[0].toLowerCase()
    if (cleanLower.endsWith('.mov')) {
        return [
            { src, type: 'video/mp4' },
            { src, type: 'video/quicktime' },
            { src },
        ]
    }
    if (cleanLower.endsWith('.webm')) {
        return [
            { src, type: 'video/webm' },
            { src },
        ]
    }
    return [
        { src, type: 'video/mp4' },
        { src },
    ]
})

const activeVideoPoster = computed(() => {
    if (!activeLightbox.value) return ''
    const thumb = activeLightbox.value.thumbnailUrl || activeLightbox.value.image || ''
    return thumb && !isVideoUrl(thumb) ? thumb : ''
})

const activeFallbackSrc = computed(() => {
    if (!activeLightbox.value) return ''
    const candidates = [
        activeLightbox.value.thumbnailUrl,
        activeLightbox.value.image,
        activeLightbox.value.url,
    ]
    return candidates.find((c) => c && !isVideoUrl(c)) || ''
})

const activeLikes = computed(() => {
    if (!activeLightbox.value) return 0
    return activeLightbox.value.likes ?? activeLightbox.value.likesCount ?? 0
})

const activeIsLiked = computed(() => {
    if (!activeLightbox.value) return false
    return Boolean(activeLightbox.value.isLiked)
})

// Navigation
const closeLightbox = () => {
    dragOffset.value = 0
    emit('update:isOpen', false)
    emit('update:modelValue', false)
    emit('close')
}

const nextPhoto = () => {
    if (!props.items || props.items.length <= 1) return
    if (!canGoNext.value) {
        dragOffset.value = 0
        return
    }
    if (currentIndex.value >= props.items.length - 1) {
        currentIndex.value = 0
    } else {
        currentIndex.value++
    }
    dragOffset.value = 0
    emit('change', currentIndex.value, props.items[currentIndex.value])
}

const prevPhoto = () => {
    if (!props.items || props.items.length <= 1) return
    if (!canGoPrev.value) {
        dragOffset.value = 0
        return
    }
    if (currentIndex.value <= 0) {
        currentIndex.value = props.items.length - 1
    } else {
        currentIndex.value--
    }
    dragOffset.value = 0
    emit('change', currentIndex.value, props.items[currentIndex.value])
}

const handleToggleLike = (event) => {
    if (event) event.stopPropagation()
    if (!activeLightbox.value) return
    emit('like', activeLightbox.value, event)
}

const onImageError = (e) => {
    if (activeFallbackSrc.value && e.target.src !== activeFallbackSrc.value) {
        e.target.src = activeFallbackSrc.value
    }
}

const videoHasError = ref(false)
const fallbackThumbFailed = ref(false)
watch(
    () => activeLightbox.value?.id,
    () => {
        videoHasError.value = false
        fallbackThumbFailed.value = false
    },
)

const onVideoError = (e) => {
    console.warn('[LightBox] Failed to play video source:', activeVideoSrc.value, e)
    videoHasError.value = true
}

// Touch swipe gesture handling
const dragOffset = ref(0)
const isDragging = ref(false)
let touchStartX = 0
let touchStartY = 0
let touchEndX = 0
let touchEndY = 0

const onTouchStart = (e) => {
    if (!e.touches || e.touches.length === 0) return
    touchStartX = e.touches[0].clientX
    touchStartY = e.touches[0].clientY
    touchEndX = touchStartX
    touchEndY = touchStartY
    isDragging.value = true
}

const onTouchMove = (e) => {
    if (!isDragging.value || !e.touches || e.touches.length === 0) return
    touchEndX = e.touches[0].clientX
    touchEndY = e.touches[0].clientY
    const deltaX = touchEndX - touchStartX
    const deltaY = touchEndY - touchStartY

    if (Math.abs(deltaX) > Math.abs(deltaY)) {
        let offset = Math.max(-120, Math.min(120, deltaX))
        if ((deltaX < 0 && !canGoNext.value) || (deltaX > 0 && !canGoPrev.value)) {
            offset = Math.max(-35, Math.min(35, deltaX * 0.2))
        }
        dragOffset.value = offset
    }
}

const onTouchEnd = () => {
    if (!isDragging.value) return
    isDragging.value = false
    const deltaX = touchEndX - touchStartX
    const deltaY = touchEndY - touchStartY

    if (Math.abs(deltaX) > 45 && Math.abs(deltaX) > Math.abs(deltaY)) {
        if (deltaX < 0) {
            nextPhoto()
        } else {
            prevPhoto()
        }
    } else {
        dragOffset.value = 0
    }
}

// Desktop mouse drag gesture handling
let mouseStartX = 0
let isMouseDown = false

const onMouseDown = (e) => {
    isMouseDown = true
    mouseStartX = e.clientX
}

const onMouseMove = (e) => {
    if (!isMouseDown) return
    const deltaX = e.clientX - mouseStartX
    let offset = Math.max(-120, Math.min(120, deltaX))
    if ((deltaX < 0 && !canGoNext.value) || (deltaX > 0 && !canGoPrev.value)) {
        offset = Math.max(-35, Math.min(35, deltaX * 0.2))
    }
    dragOffset.value = offset
}

const onMouseUp = (e) => {
    if (!isMouseDown) return
    isMouseDown = false
    const deltaX = e.clientX - mouseStartX
    if (deltaX < -50) {
        nextPhoto()
    } else if (deltaX > 50) {
        prevPhoto()
    } else {
        dragOffset.value = 0
    }
}

// Keyboard navigation
const handleKeyDown = (e) => {
    if (!isVisible.value) return
    if (e.key === 'ArrowRight') {
        nextPhoto()
    } else if (e.key === 'ArrowLeft') {
        prevPhoto()
    } else if (e.key === 'Escape') {
        closeLightbox()
    }
}

const handleDelete = () => {
    if (!activeLightbox.value) return
    emit('delete', activeLightbox.value)
}

// Download active media
const isDownloading = ref(false)

const handleDownload = async () => {
    if (!activeLightbox.value || isDownloading.value) return
    isDownloading.value = true

    try {
        const item = activeLightbox.value
        await downloadMediaFile({
            id: item.photoId || item.id,
            url: item.fullUrl || item.url || item.videoUrl || activeImageSrc.value,
            storageKey: item.storageKey || item.storage_key,
            fileName: item.fileName || item.title,
            defaultPrefix: `gallery-${item.photoId || item.id || 'photo'}`,
            isVideo: isActiveVideo.value,
        })
        emit('download', item)
    } catch (err) {
        console.warn('[LightBox] Download failed:', err)
    } finally {
        isDownloading.value = false
    }
}

watch(currentIndex, () => {
    isDownloading.value = false
})

onMounted(() => {
    if (isVisible.value && typeof window !== 'undefined') {
        window.addEventListener('keydown', handleKeyDown)
    }
})

onBeforeUnmount(() => {
    if (typeof window !== 'undefined') {
        window.removeEventListener('keydown', handleKeyDown)
    }
})
</script>

<template>
    <teleport to="body">
        <div v-if="isVisible && activeLightbox" class="vault-lightbox" @click="closeLightbox">
            <!-- Lightbox Header -->
            <header class="vault-lightbox__header" @click.stop>
                <div class="vault-lightbox__user">
                    <span class="vault-lightbox__dot"></span>
                    <div>
                        <div class="vault-lightbox__author">Captured by {{ activeAuthor }}</div>
                        <div class="vault-lightbox__meta-row">
                            <span class="vault-lightbox__time">{{ activeTime }}</span>
                            <span v-if="items.length > 0" class="vault-lightbox__counter">
                                ({{ currentIndex + 1 }} of {{ items.length }})
                            </span>
                        </div>
                    </div>
                </div>
                <div class="vault-lightbox__header-actions">
                    <button v-if="canDownload" aria-label="Download Photo" class="vault-lightbox__download" type="button"
                        :disabled="isDownloading" title="Download Photo" @click="handleDownload">
                        <span class="material-symbols-outlined">{{ isDownloading ? 'hourglass_top' : 'download' }}</span>
                    </button>
                    <button v-if="canDelete" aria-label="Delete Photo" class="vault-lightbox__delete" type="button"
                        @click="handleDelete">
                        <JIcon name="trash" color="danger" />
                    </button>
                    <button aria-label="Close Lightbox" class="vault-lightbox__close" type="button"
                        @click="closeLightbox">
                        <span class="material-symbols-outlined">close</span>
                    </button>
                </div>
            </header>

            <!-- Lightbox Swipe Body -->
            <div class="vault-lightbox__body" @click.stop @mousedown="onMouseDown" @mousemove="onMouseMove"
                @mouseup="onMouseUp" @touchend="onTouchEnd" @touchmove="onTouchMove" @touchstart="onTouchStart">
                <!-- Media Element with swipe animation -->
                <div class="vault-lightbox__media-wrap" :style="{
                    transform: `translateX(${dragOffset}px)`,
                    opacity: `${1 - Math.abs(dragOffset) / 300}`,
                }">
                    <video v-if="isActiveVideo && !videoHasError" :key="activeVideoSrc" controls autoplay playsinline
                        preload="auto" :poster="activeVideoPoster || undefined" class="vault-lightbox__media"
                        @error="onVideoError">
                        <source v-for="(s, sIdx) in activeVideoSources" :key="sIdx" :src="s.src" :type="s.type"
                            @error="sIdx === activeVideoSources.length - 1 && onVideoError($event)" />
                    </video>
                    <div v-else-if="isActiveVideo && videoHasError" class="vault-lightbox__video-unsupported">
                        <img v-if="activeFallbackSrc && !fallbackThumbFailed" :alt="activeTitle"
                            class="vault-lightbox__media vault-lightbox__video-fallback-img" :src="activeFallbackSrc"
                            @error="fallbackThumbFailed = true">
                        <div class="vault-lightbox__video-unsupported-card">
                            <span class="material-symbols-outlined">videocam_off</span>
                            <p>This video format cannot be played directly in this browser.</p>
                            <button type="button" class="vault-lightbox__video-fallback-btn" :disabled="isDownloading"
                                @click.stop="handleDownload">
                                <span class="material-symbols-outlined">download</span>
                                <span>{{ isDownloading ? 'Downloading...' : 'Download Video' }}</span>
                            </button>
                        </div>
                    </div>
                    <img v-else :alt="activeTitle" class="vault-lightbox__media" :src="activeImageSrc"
                        @error="onImageError">
                </div>

                <!-- Swipe guidance pill (only if multiple photos) -->
                <div v-if="items.length > 1" class="vault-lightbox__swipe-hint">
                    <span class="material-symbols-outlined">swipe</span>
                    <span>Swipe left or right</span>
                </div>
            </div>

            <!-- Lightbox Footer -->
            <footer class="vault-lightbox__footer" @click.stop>
                <div class="vault-lightbox__caption">
                    <span class="vault-lightbox__category">{{ activeCategory }}</span>
                    <h3 class="vault-lightbox__title">{{ activeTitle }}</h3>
                </div>

                <div v-if="showLike" class="vault-lightbox__actions">
                    <button class="vault-lightbox__like-btn" :class="{ 'is-liked': activeIsLiked }" type="button"
                        @click="handleToggleLike($event)">
                        <span class="material-symbols-outlined">favorite</span>
                        <span>{{ activeLikes }}</span>
                    </button>
                </div>
            </footer>
        </div>
    </teleport>
</template>

<style scoped>
.vault-lightbox__video-unsupported {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1rem;
    max-width: 100%;
    max-height: 70vh;
}

.vault-lightbox__video-fallback-img {
    max-height: 50vh;
    opacity: 0.45;
}

.vault-lightbox__video-unsupported-card {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.75rem;
    padding: 1.5rem 1.75rem;
    border-radius: 1rem;
    background: rgba(31, 27, 24, 0.9);
    border: 1px solid rgba(255, 255, 255, 0.16);
    color: #fff8f5;
    text-align: center;
    max-width: 20rem;
}

.vault-lightbox__video-unsupported-card p {
    margin: 0;
    font-size: 13px;
    line-height: 1.5;
    color: rgba(255, 248, 245, 0.82);
}

.vault-lightbox__video-fallback-btn {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.55rem 1.1rem;
    border-radius: 9999px;
    border: none;
    background: #c5a059;
    color: #261900;
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
}
</style>
