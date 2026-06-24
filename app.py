import os
import time
import urllib.request
import urllib.error
import xml.etree.ElementTree as ET
from flask import Flask, jsonify, render_template, request

app = Flask(__name__)

# Cache configuration
CACHE_FILE = 'feed_cache.xml'
CACHE_EXPIRY = 3600  # 1 hour cache validity
LAST_FETCHED = 0

def fetch_feed_data(force=False):
    global LAST_FETCHED
    now = time.time()
    
    # Try to return cached file if not forced and within cache duration
    if not force and os.path.exists(CACHE_FILE) and (now - LAST_FETCHED < CACHE_EXPIRY):
        try:
            with open(CACHE_FILE, 'r', encoding='utf-8') as f:
                return f.read(), False
        except Exception:
            pass  # Fallback to fetching if file reading fails
            
    # Fetch from source feed
    url = "https://docs.cloud.google.com/feeds/bigquery-release-notes.xml"
    req = urllib.request.Request(
        url, 
        headers={'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'}
    )
    
    try:
        with urllib.request.urlopen(req, timeout=15) as response:
            xml_data = response.read().decode('utf-8')
            
        # Update cached content
        with open(CACHE_FILE, 'w', encoding='utf-8') as f:
            f.write(xml_data)
        LAST_FETCHED = now
        return xml_data, True
    except urllib.error.URLError as e:
        # Fallback to cached content if network is down
        if os.path.exists(CACHE_FILE):
            with open(CACHE_FILE, 'r', encoding='utf-8') as f:
                return f.read(), False
        raise e

def parse_feed_xml(xml_data):
    root = ET.fromstring(xml_data)
    ns = {'atom': 'http://www.w3.org/2005/Atom'}
    
    entries = []
    feed_title_elem = root.find('atom:title', ns)
    feed_title = feed_title_elem.text if feed_title_elem is not None else "BigQuery Release Notes"
    
    feed_updated_elem = root.find('atom:updated', ns)
    feed_updated = feed_updated_elem.text if feed_updated_elem is not None else ""
    
    for entry in root.findall('atom:entry', ns):
        title = entry.find('atom:title', ns)
        title_text = title.text if title is not None else ""
        
        id_elem = entry.find('atom:id', ns)
        id_text = id_elem.text if id_elem is not None else ""
        
        updated = entry.find('atom:updated', ns)
        updated_text = updated.text if updated is not None else ""
        
        link = entry.find('atom:link[@rel="alternate"]', ns)
        if link is None:
            link = entry.find('atom:link', ns)
        link_href = link.attrib.get('href', '') if link is not None else ""
        
        content = entry.find('atom:content', ns)
        content_text = content.text if content is not None else ""
        
        entries.append({
            'title': title_text,
            'id': id_text,
            'updated': updated_text,
            'link': link_href,
            'content': content_text
        })
        
    return {
        'title': feed_title,
        'updated': feed_updated,
        'entries': entries
    }

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/api/releases')
def get_releases():
    force = request.args.get('force', 'false').lower() == 'true'
    try:
        xml_data, fetched = fetch_feed_data(force=force)
        parsed_data = parse_feed_xml(xml_data)
        parsed_data['fetched_from_source'] = fetched
        parsed_data['last_fetched_time'] = LAST_FETCHED
        return jsonify(parsed_data)
    except Exception as e:
        return jsonify({'error': str(e)}), 500

if __name__ == '__main__':
    # Try to initialize the last cache modification time from the cache file
    if os.path.exists(CACHE_FILE):
        LAST_FETCHED = os.path.getmtime(CACHE_FILE)
    app.run(debug=True, port=5000)
