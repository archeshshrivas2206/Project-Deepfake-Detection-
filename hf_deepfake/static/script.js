document.addEventListener('DOMContentLoaded', () => {
    // DOM Elements
    const fileInput = document.getElementById('file-upload');
    const uploadArea = document.getElementById('upload-area');
    const analyzeBtn = document.getElementById('analyze-btn');
    const videoOptions = document.getElementById('video-options');
    
    // Preview Elements
    const previewContainer = document.getElementById('preview-container');
    const placeholderText = document.getElementById('placeholder-text');
    const imagePreview = document.getElementById('image-preview');
    const videoPreview = document.getElementById('video-preview');

    // Result Elements
    const resultCard = document.getElementById('result-card');
    const verdictValue = document.getElementById('verdict-value');
    const verdictBox = document.getElementById('verdict-box');
    const fakeBar = document.getElementById('bar-fake');
    const realBar = document.getElementById('bar-real');
    const fakeVal = document.getElementById('val-fake');
    const realVal = document.getElementById('val-real');

    let currentFile = null;

    // Drag & Drop
    ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
        uploadArea.addEventListener(eventName, e => {
            e.preventDefault();
            e.stopPropagation();
        }, false);
    });

    ['dragenter', 'dragover'].forEach(eventName => {
        uploadArea.addEventListener(eventName, () => {
            uploadArea.classList.add('drag-over');
        }, false);
    });

    ['dragleave', 'drop'].forEach(eventName => {
        uploadArea.addEventListener(eventName, () => {
            uploadArea.classList.remove('drag-over');
        }, false);
    });

    uploadArea.addEventListener('drop', e => {
        const dt = e.dataTransfer;
        const files = dt.files;
        handleFiles(files);
    });

    fileInput.addEventListener('change', function() {
        handleFiles(this.files);
    });

    function handleFiles(files) {
        if (files.length > 0) {
            currentFile = files[0];
            updatePreview(currentFile);
            
            // Check if video to show options
            if (currentFile.type.startsWith('video/')) {
                videoOptions.classList.remove('hidden');
            } else {
                videoOptions.classList.add('hidden');
            }
            // Reset results
            resultCard.classList.add('hidden');
            analyzeBtn.disabled = false;
        }
    }

    function updatePreview(file) {
        placeholderText.classList.add('hidden');
        const url = URL.createObjectURL(file);

        if (file.type.startsWith('video/')) {
            imagePreview.classList.add('hidden');
            videoPreview.classList.remove('hidden');
            videoPreview.src = url;
            videoPreview.load();
        } else {
            videoPreview.classList.add('hidden');
            imagePreview.classList.remove('hidden');
            imagePreview.src = url;
            videoPreview.src = '';
        }
    }

    analyzeBtn.addEventListener('click', async () => {
        if (!currentFile) return;

        setLoading(true);

        const formData = new FormData();
        formData.append('file', currentFile);

        const isVideo = currentFile.type.startsWith('video/');
        const endpoint = isVideo ? '/predict_video' : '/predict_image';

        if (isVideo) {
            formData.append('sample_every_n', document.getElementById('opt-sample').value || 15);
            formData.append('max_samples', document.getElementById('opt-max').value || 30);
            formData.append('threshold', document.getElementById('opt-thresh').value || 0.5);
        }

        try {
            const response = await fetch(endpoint, {
                method: 'POST',
                body: formData
            });

            if (!response.ok) throw new Error(await response.text());

            const data = await response.json();
            displayResults(data, isVideo);

        } catch (error) {
            console.error('Error:', error);
            alert('Analysis failed: ' + error.message);
        } finally {
            setLoading(false);
        }
    });

    function setLoading(isLoading) {
        analyzeBtn.disabled = isLoading;
        if (isLoading) {
            analyzeBtn.innerHTML = '<div class="spinner"></div> Processing...';
        } else {
            analyzeBtn.innerHTML = 'Analyze Media';
        }
    }

    function displayResults(data, isVideo) {
        resultCard.classList.remove('hidden');
        
        let score = 0;
        if (isVideo) {
            score = data.mean_smoothed ?? data.mean_raw ?? 0;
        } else {
            score = data.fake_score ?? 0;
        }
        
        // Clamp and Percentages
        score = Math.min(Math.max(score, 0), 1);
        const fakePct = Math.round(score * 100);
        const realPct = 100 - fakePct;

        // Visuals
        const isFake = score >= 0.5;
        verdictValue.textContent = isFake ? "FAKE" : "REAL";
        
        verdictBox.className = 'verdict-box ' + (isFake ? 'fake' : 'real');
        
        fakeBar.style.width = `${fakePct}%`;
        fakeVal.textContent = `${fakePct}%`;
        
        realBar.style.width = `${realPct}%`;
        realVal.textContent = `${realPct}%`;

        // Scroll to results
        resultCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
});
