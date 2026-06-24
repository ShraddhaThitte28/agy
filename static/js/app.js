document.addEventListener('DOMContentLoaded', () => {
    // State management
    let allUpdates = [];
    let filteredUpdates = [];
    let selectedUpdate = null;
    let selectedTemplate = 'standard';
    let lastFetchedTimestamp = null;
    let timeAgoInterval = null;

    // DOM Elements
    const refreshBtn = document.getElementById('refresh-btn');
    const lastFetchedStatus = document.getElementById('last-fetched-status');
    const searchInput = document.getElementById('search-input');
    const filterTagsContainer = document.getElementById('filter-tags');
    const feedList = document.getElementById('feed-list');
    const entriesCount = document.getElementById('entries-count');
    const cacheIndicator = document.getElementById('cache-indicator');
    
    const detailsPlaceholder = document.getElementById('details-placeholder');
    const detailsLayout = document.getElementById('details-layout');
    const detailsBadge = document.getElementById('details-badge');
    const detailsDate = document.getElementById('details-date');
    const detailsSourceLink = document.getElementById('details-source-link');
    const releaseDescriptionContent = document.getElementById('release-description-content');
    
    const tweetTextarea = document.getElementById('tweet-textarea');
    const tweetPreviewText = document.getElementById('tweet-preview-text');
    const charCountText = document.getElementById('char-count-text');
    const charProgressBar = document.querySelector('.char-progress-ring .bar');
    const charCounterContainer = document.getElementById('char-counter');
    const copyTweetBtn = document.getElementById('copy-tweet-btn');
    const shareTweetBtn = document.getElementById('share-tweet-btn');
    const toast = document.getElementById('toast');
    const toastMessage = document.getElementById('toast-message');

    // Init App
    fetchReleaseNotes(false);

    // Event Listeners
    refreshBtn.addEventListener('click', () => fetchReleaseNotes(true));
    
    searchInput.addEventListener('input', () => {
        applyFilters();
    });

    filterTagsContainer.addEventListener('click', (e) => {
        if (e.target.classList.contains('filter-tag')) {
            document.querySelectorAll('.filter-tag').forEach(tag => tag.classList.remove('active'));
            e.target.classList.add('active');
            applyFilters();
        }
    });

    // Template selection clicks
    document.querySelectorAll('.template-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            document.querySelectorAll('.template-btn').forEach(b => b.classList.remove('active'));
            e.target.classList.add('active');
            selectedTemplate = e.target.dataset.template;
            updateTweetComposerText();
        });
    });

    // Realtime tweet preview & counter
    tweetTextarea.addEventListener('input', () => {
        const text = tweetTextarea.value;
        updateTweetPreviewAndCounter(text);
    });

    // Hashtag helper pill clicks
    document.querySelectorAll('.helper-tag').forEach(pill => {
        pill.addEventListener('click', () => {
            const hashtag = pill.dataset.tag;
            let text = tweetTextarea.value.trim();
            if (!text.includes(hashtag)) {
                tweetTextarea.value = text + ' ' + hashtag;
                tweetTextarea.dispatchEvent(new Event('input'));
            }
        });
    });

    // Action buttons
    copyTweetBtn.addEventListener('click', () => {
        const text = tweetTextarea.value;
        if (!text) return;
        
        navigator.clipboard.writeText(text)
            .then(() => showToast('Copied to clipboard!'))
            .catch(() => showToast('Failed to copy, please copy manually.'));
    });

    shareTweetBtn.addEventListener('click', () => {
        const text = tweetTextarea.value;
        if (!text || text.length > 280) return;
        
        const twitterUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`;
        window.open(twitterUrl, '_blank');
    });

    // Core Fetch Function
    function fetchReleaseNotes(force = false) {
        document.body.classList.add('loading');
        refreshBtn.disabled = true;
        
        // Show shimmers while fetching
        feedList.innerHTML = `
            <div class="shimmer-card">
                <div class="shimmer-line sh-short"></div>
                <div class="shimmer-line sh-long"></div>
                <div class="shimmer-line sh-medium"></div>
            </div>
            <div class="shimmer-card">
                <div class="shimmer-line sh-short"></div>
                <div class="shimmer-line sh-long"></div>
                <div class="shimmer-line sh-medium"></div>
            </div>
            <div class="shimmer-card">
                <div class="shimmer-line sh-short"></div>
                <div class="shimmer-line sh-long"></div>
                <div class="shimmer-line sh-medium"></div>
            </div>
        `;

        fetch(`/api/releases?force=${force}`)
            .then(res => {
                if (!res.ok) throw new Error('API server returned an error.');
                return res.json();
            })
            .then(data => {
                if (data.error) throw new Error(data.error);
                
                // Parse entries
                allUpdates = parseUpdatesFromFeed(data);
                lastFetchedTimestamp = data.last_fetched_time * 1000;
                
                // Update header status
                updateTimeAgo();
                if (timeAgoInterval) clearInterval(timeAgoInterval);
                timeAgoInterval = setInterval(updateTimeAgo, 30000); // update every 30s
                
                // Update cache indicator
                if (data.fetched_from_source) {
                    cacheIndicator.textContent = '● Freshly updated';
                    cacheIndicator.style.color = 'var(--color-feature)';
                } else {
                    cacheIndicator.textContent = '● Cached feed';
                    cacheIndicator.style.color = 'var(--text-dark)';
                }

                // Render list
                applyFilters();
                
                // If force-refreshed, notify user
                if (force) {
                    showToast('Release notes updated!');
                }
            })
            .catch(err => {
                console.error(err);
                feedList.innerHTML = `
                    <div class="empty-state">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                            <polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2"></polygon>
                            <line x1="12" y1="8" x2="12" y2="12"></line>
                            <line x1="12" y1="16" x2="12.01" y2="16"></line>
                        </svg>
                        <h3>Fetch Failed</h3>
                        <p>${err.message || 'Check your internet connection and try again.'}</p>
                    </div>
                `;
                lastFetchedStatus.textContent = 'Error';
            })
            .finally(() => {
                document.body.classList.remove('loading');
                refreshBtn.disabled = false;
            });
    }

    // Parse BQ XML structure into distinct atomic updates
    function parseUpdatesFromFeed(data) {
        const parsedList = [];
        if (!data.entries) return parsedList;

        data.entries.forEach(entry => {
            const doc = document.createElement('div');
            doc.innerHTML = entry.content;
            
            const children = Array.from(doc.children);
            let currentType = 'Announcement';
            let currentNodes = [];
            
            children.forEach(child => {
                if (child.tagName === 'H3') {
                    // Save previous accumulated note (if not Deprecated)
                    if (currentNodes.length > 0) {
                        const tempDiv = document.createElement('div');
                        currentNodes.forEach(n => tempDiv.appendChild(n.cloneNode(true)));
                        
                        if (!currentType.toUpperCase().includes('DEPRECATE')) {
                            parsedList.push({
                                id: entry.id + '-' + parsedList.length,
                                date: entry.title,
                                type: currentType,
                                html: tempDiv.innerHTML,
                                text: tempDiv.textContent.trim(),
                                link: entry.link
                            });
                        }
                        currentNodes = [];
                    }
                    currentType = child.textContent.trim();
                } else {
                    currentNodes.push(child);
                }
            });
            
            // Push final group (if not Deprecated)
            if (currentNodes.length > 0) {
                const tempDiv = document.createElement('div');
                currentNodes.forEach(n => tempDiv.appendChild(n.cloneNode(true)));
                
                if (!currentType.toUpperCase().includes('DEPRECATE')) {
                    parsedList.push({
                        id: entry.id + '-' + parsedList.length,
                        date: entry.title,
                        type: currentType,
                        html: tempDiv.innerHTML,
                        text: tempDiv.textContent.trim(),
                        link: entry.link
                    });
                }
            }
        });
        
        return parsedList;
    }

    // Apply Filter & Search parameters
    function applyFilters() {
        const query = searchInput.value.toLowerCase().trim();
        const activeCategory = document.querySelector('.filter-tag.active').dataset.category;
        
        filteredUpdates = allUpdates.filter(update => {
            const matchesSearch = update.text.toLowerCase().includes(query) || 
                                 update.type.toLowerCase().includes(query) || 
                                 update.date.toLowerCase().includes(query);
            
            const matchesCategory = activeCategory === 'ALL' || 
                                   update.type.toUpperCase() === activeCategory;
            
            return matchesSearch && matchesCategory;
        });

        renderList();
    }

    // Render Cards in Feed Panel
    function renderList() {
        entriesCount.textContent = `Showing ${filteredUpdates.length} update${filteredUpdates.length === 1 ? '' : 's'}`;
        
        if (filteredUpdates.length === 0) {
            feedList.innerHTML = `
                <div class="empty-state">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                        <circle cx="11" cy="11" r="8"></circle>
                        <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                    </svg>
                    <h3>No results found</h3>
                    <p>Try refining your search keyword or selected category filter.</p>
                </div>
            `;
            return;
        }

        feedList.innerHTML = '';
        filteredUpdates.forEach(update => {
            const card = document.createElement('div');
            card.className = `release-card ${selectedUpdate && selectedUpdate.id === update.id ? 'active' : ''}`;
            
            // Map categories to badges
            const badgeClass = getBadgeClass(update.type);
            
            card.innerHTML = `
                <div class="card-meta">
                    <span class="card-date">${update.date}</span>
                    <span class="badge ${badgeClass}">${update.type}</span>
                </div>
                <div class="card-title">${extractTitleSnippet(update.text)}</div>
                <div class="card-snippet">${update.text}</div>
            `;

            card.addEventListener('click', () => selectUpdate(update));
            feedList.appendChild(card);
        });
    }

    // Select and show details for an update
    function selectUpdate(update) {
        selectedUpdate = update;
        
        // Highlight active card in feed list
        document.querySelectorAll('.release-card').forEach(card => card.classList.remove('active'));
        const activeCard = Array.from(feedList.children).find(c => {
            const snip = c.querySelector('.card-snippet');
            return snip && snip.textContent === update.text;
        });
        if (activeCard) activeCard.classList.add('active');

        // Show details layout
        detailsPlaceholder.style.display = 'none';
        detailsLayout.style.display = 'grid';

        // Load details content
        detailsBadge.textContent = update.type;
        detailsBadge.className = `badge ${getBadgeClass(update.type)}`;
        detailsDate.textContent = update.date;
        detailsSourceLink.href = update.link;
        releaseDescriptionContent.innerHTML = update.html;

        // Populate tweet composer
        updateTweetComposerText();
        
        // Scroll to top of details pane (needed for mobile view)
        document.getElementById('details-panel').scrollTop = 0;
    }

    // Helper to generate text by template type
    function updateTweetComposerText() {
        if (!selectedUpdate) return;
        
        let desc = selectedUpdate.text;
        
        // Smart Clean-up: If description is long, we truncate it but make it clear
        // Twitter allows 280 characters. Standard template adds headers and links (~100-120 chars)
        // Leaving about 150-160 characters for BQ text.
        const maxDescLength = 150;
        if (desc.length > maxDescLength) {
            desc = desc.substring(0, maxDescLength).trim() + '...';
        }

        let tweetText = '';
        const url = selectedUpdate.link;

        switch (selectedTemplate) {
            case 'minimalist':
                tweetText = `BigQuery Release (${selectedUpdate.type}):\n${desc}\n\nLink: ${url}`;
                break;
            case 'professional':
                tweetText = `📢 Google Cloud BigQuery Note\n📅 ${selectedUpdate.date}\n\n🔹 Type: ${selectedUpdate.type}\n🔹 Details: ${desc}\n\n🔗 Release Notes: ${url}\n\n#BigQuery #GCP #GoogleCloud`;
                break;
            case 'standard':
            default:
                tweetText = `🚀 BigQuery Release Update (${selectedUpdate.date}):\n\n${desc}\n\nRead more here: ${url} #BigQuery #GoogleCloud`;
                break;
        }

        tweetTextarea.value = tweetText;
        updateTweetPreviewAndCounter(tweetText);
    }

    // Live update preview block and characters indicator
    function updateTweetPreviewAndCounter(text) {
        const charCount = text.length;
        charCountText.textContent = `${charCount} / 280`;

        // Ring progress logic (r=9, circumference = 2 * PI * 9 = 56.54)
        const circumference = 56.54;
        const progress = Math.min(charCount / 280, 1.0);
        const dashOffset = circumference - (progress * circumference);
        charProgressBar.style.strokeDashoffset = dashOffset;

        // Class toggling based on boundaries
        charCounterContainer.className = 'char-counter';
        if (charCount >= 280) {
            charCounterContainer.classList.add('danger');
            shareTweetBtn.disabled = true;
        } else if (charCount >= 240) {
            charCounterContainer.classList.add('warning');
            shareTweetBtn.disabled = false;
        } else {
            shareTweetBtn.disabled = false;
        }

        // Live preview formatting (handles hashtags, mentions, links)
        if (!text.trim()) {
            tweetPreviewText.innerHTML = '<span style="color: var(--text-dark)">Draft text goes here...</span>';
        } else {
            tweetPreviewText.innerHTML = formatTweetPreview(text);
        }
    }

    // Text formatting for mockup Twitter card
    function formatTweetPreview(text) {
        let escaped = text
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;");
            
        // Hashtag match
        escaped = escaped.replace(/(#[a-zA-Z0-9_]+)/g, '<span class="highlight">$1</span>');
        
        // Mention match
        escaped = escaped.replace(/(@[a-zA-Z0-9_]+)/g, '<span class="highlight">$1</span>');
        
        // Link match
        escaped = escaped.replace(/(https?:\/\/[^\s]+)/g, '<span class="highlight">$1</span>');
        
        return escaped;
    }

    // Status elapsed time checker
    function updateTimeAgo() {
        if (!lastFetchedTimestamp) {
            lastFetchedStatus.textContent = 'Checking...';
            return;
        }
        
        const seconds = Math.floor((new Date() - lastFetchedTimestamp) / 1000);
        
        if (seconds < 5) {
            lastFetchedStatus.textContent = 'Just now';
        } else if (seconds < 60) {
            lastFetchedStatus.textContent = `${seconds}s ago`;
        } else if (seconds < 3600) {
            const minutes = Math.floor(seconds / 60);
            lastFetchedStatus.textContent = `${minutes}m ago`;
        } else {
            const hours = Math.floor(seconds / 3600);
            lastFetchedStatus.textContent = `${hours}h ago`;
        }
    }

    // Helper functions
    function getBadgeClass(type) {
        const key = type.toUpperCase();
        if (key.includes('FEATURE')) return 'badge-feature';
        if (key.includes('CHANGE')) return 'badge-changed';
        if (key.includes('DEPRECATE')) return 'badge-deprecated';
        if (key.includes('BUG') || key.includes('FIX')) return 'badge-bugfix';
        if (key.includes('ISSUE')) return 'badge-issue';
        if (key.includes('ANNOUNCE')) return 'badge-announcement';
        return 'badge-default';
    }

    function extractTitleSnippet(text) {
        // Extract the first sentence or first 50 chars as a summary title
        const match = text.match(/^[^.!?]+/);
        let title = match ? match[0] : text;
        if (title.length > 55) {
            title = title.substring(0, 52) + '...';
        }
        return title;
    }

    function showToast(msg) {
        toastMessage.textContent = msg;
        toast.classList.add('show');
        setTimeout(() => {
            toast.classList.remove('show');
        }, 2500);
    }
});
