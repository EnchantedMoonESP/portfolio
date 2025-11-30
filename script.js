// Definición global de la función para crear instancias de carrusel
function createCarouselInstance(options) {
    const sceneElement = document.getElementById(options.sceneId);
    if (!sceneElement) {
        // console.log(`Carousel scene element with ID '${options.sceneId}' not found. Skipping.`);
        return;
    }

    const carouselElement = document.getElementById(options.carouselId);
    const prevButton = document.getElementById(options.prevButtonId);
    const nextButton = document.getElementById(options.nextButtonId);
    const toggleAutoplayButton = document.getElementById(options.toggleAutoplayButtonId);
    const images = options.imagesArray;

    if (!carouselElement || !prevButton || !nextButton || !toggleAutoplayButton) {
        // console.error(`One or more carousel control elements are missing for carousel with scene ID '${options.sceneId}'.`);
        return;
    }

    const numItems = images.length;
    if (numItems === 0) {
        // console.warn(`No images provided for the carousel with scene ID '${options.sceneId}'.`);
        carouselElement.innerHTML = "<p>No hay ítems para mostrar en el carrusel.</p>";
        return;
    }

    const rootStyle = getComputedStyle(document.documentElement);
    const itemWidth = parseFloat(rootStyle.getPropertyValue('--item-width'));
    const FLOAT_DURATION_SECONDS = parseFloat(rootStyle.getPropertyValue('--float-duration').replace('s', ''));
    let radiusMultiplierValue = parseFloat(rootStyle.getPropertyValue('--radius-multiplier'));
    const radius = (itemWidth / 2 / Math.tan(Math.PI / numItems)) * radiusMultiplierValue;
    const anglePerItem = 360 / numItems;

    let currentRawAngle = 0;
    let targetAngle = 0;
    let currentItemIndex = 0;
    let isAutoplaying = true;
    let autoplayFrameID = null;
    let lastTimestamp = 0;
    let isZoomed = false;
    let currentlyZoomedItemElement = null;
    let originalItemTransforms = [];
    let zoomTimeoutId = null;
    let isDragging = false;
    let didDrag = false;
    let dragStartX = 0;
    let dragStartAngle = 0;
    let dragLastX = 0;
    let dragVelocity = 0;
    let inertiaFrameID = null;

    const DRAG_MOVEMENT_THRESHOLD = 5;
    const CAROUSEL_SNAP_TRANSITION_STYLE = `transform 0.6s cubic-bezier(0.25, 0.8, 0.25, 1)`;
    const Z_INDEX_SCENE_DEFAULT = sceneElement.style.zIndex || 1;
    const Z_INDEX_SCENE_ZOOMED = 20;

    function setupCarouselItems() {
        sceneElement.style.zIndex = Z_INDEX_SCENE_DEFAULT;
        carouselElement.innerHTML = '';
        originalItemTransforms = [];

        images.forEach((src, index) => {
            const item = document.createElement('div');
            item.classList.add('carousel-item');
            item.dataset.index = index;

            const floatWrapper = document.createElement('div');
            floatWrapper.classList.add('item-float-wrapper');
            const simpleDelay = -(index * (FLOAT_DURATION_SECONDS / (numItems > 1 ? numItems : 2)) * 0.5);
            floatWrapper.style.animationDelay = `${simpleDelay}s`;

            const frontFace = document.createElement('div');
            frontFace.classList.add('item-face', 'item-front');
            const img = document.createElement('img');
            img.src = src;
            img.alt = `Mockup ${index + 1}`;
            frontFace.appendChild(img);

            const backFace = document.createElement('div');
            backFace.classList.add('item-face', 'item-back');
            const backText = document.createElement('span');
            backText.textContent = `Detalle ${index + 1}`;
            backFace.appendChild(backText);

            floatWrapper.appendChild(frontFace);
            floatWrapper.appendChild(backFace);
            item.appendChild(floatWrapper);

            const itemAngle = anglePerItem * index;
            const baseTransformValue = `rotateY(${itemAngle}deg) translateZ(${radius}px)`;
            item.style.transform = baseTransformValue;
            originalItemTransforms[index] = baseTransformValue;

            item.addEventListener('click', function() {
                if (didDrag) { return; }
                const clickedItemElement = this;
                const clickedIndex = parseInt(clickedItemElement.dataset.index);
                if (zoomTimeoutId) { clearTimeout(zoomTimeoutId); zoomTimeoutId = null; }
                if (isZoomed && clickedItemElement === currentlyZoomedItemElement) {
                    toggleZoom(clickedItemElement);
                } else if (!isZoomed && clickedIndex === currentItemIndex) {
                    toggleZoom(clickedItemElement);
                } else if (!isZoomed && clickedIndex !== currentItemIndex) {
                    if (currentlyZoomedItemElement) { toggleZoom(currentlyZoomedItemElement); }
                    stopAutoplay();
                    currentItemIndex = clickedIndex;
                    targetAngle = calculateAdjustedTargetAngle(-currentItemIndex * anglePerItem);
                    applyCarouselRotation(targetAngle, true);
                }
            });
            carouselElement.appendChild(item);
        });
        updateActiveItemVisuals();
    }

    function calculateAdjustedTargetAngle(canonicalTargetAngle) {
        let diff = canonicalTargetAngle - currentRawAngle;
        while (diff > 180) { diff -= 360; }
        while (diff < -180) { diff += 360; }
        return currentRawAngle + diff;
    }

    function applyCarouselRotation(angle, useTransition = false) {
        currentRawAngle = angle;
        carouselElement.style.transition = useTransition ? CAROUSEL_SNAP_TRANSITION_STYLE : 'none';
        carouselElement.style.transform = `rotateY(${currentRawAngle}deg)`;
        updateActiveItemVisuals();
    }

    function updateActiveItemVisuals() {
        let visuallyClosestIndex = Math.round(-currentRawAngle / anglePerItem);
        visuallyClosestIndex = (visuallyClosestIndex % numItems + numItems) % numItems;
        carouselElement.querySelectorAll('.carousel-item').forEach((item, idx) => {
            item.classList.toggle('is-active', idx === visuallyClosestIndex);
        });
        if (!isZoomed && !isDragging) {
            currentItemIndex = visuallyClosestIndex;
        }
    }

    function animateAutoplay(timestamp) {
        if (!isAutoplaying || isDragging || isZoomed) {
            if (autoplayFrameID) cancelAnimationFrame(autoplayFrameID);
            autoplayFrameID = null;
            lastTimestamp = 0;
            return;
        }
        if (lastTimestamp === 0) lastTimestamp = timestamp;
        const deltaTime = timestamp - lastTimestamp;
        lastTimestamp = timestamp;
        const currentRotationTimeMs = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--rotation-time-ms'));
        const rotationSpeedPerMs = 360 / currentRotationTimeMs;
        const newAngle = currentRawAngle - (rotationSpeedPerMs * deltaTime);
        applyCarouselRotation(newAngle, false);
        autoplayFrameID = requestAnimationFrame(animateAutoplay);
    }

    function startAutoplay() {
        const isVerySmallMobileForStart = window.innerWidth <= 480;
        if (isVerySmallMobileForStart && options.disableAutoplayOnSmallMobile) {
            isAutoplaying = false;
            if (toggleAutoplayButton) toggleAutoplayButton.textContent = 'Reanudar';
            return;
        }
        if (isZoomed || isDragging || (isAutoplaying && autoplayFrameID)) return;
        isAutoplaying = true;
        if (toggleAutoplayButton) toggleAutoplayButton.textContent = 'Pausar';
        lastTimestamp = 0;
        if (autoplayFrameID) cancelAnimationFrame(autoplayFrameID);
        autoplayFrameID = requestAnimationFrame(animateAutoplay);
    }

    function stopAutoplay(performSnapToAlignCurrent = false) {
        const wasAutoplayingBeforeThisCall = isAutoplaying;
        isAutoplaying = false;
        if (autoplayFrameID) { cancelAnimationFrame(autoplayFrameID); autoplayFrameID = null; }
        if (toggleAutoplayButton && (wasAutoplayingBeforeThisCall || performSnapToAlignCurrent)) {
             toggleAutoplayButton.textContent = 'Reanudar';
        }
        if (performSnapToAlignCurrent && !isDragging) {
            targetAngle = calculateAdjustedTargetAngle(-currentItemIndex * anglePerItem);
            applyCarouselRotation(targetAngle, true);
        }
    }

    if (toggleAutoplayButton) {
        toggleAutoplayButton.addEventListener('click', () => {
            if (isDragging || didDrag) return;
            if (zoomTimeoutId) { clearTimeout(zoomTimeoutId); zoomTimeoutId = null; }
            if (isZoomed && currentlyZoomedItemElement) {
                toggleZoom(currentlyZoomedItemElement);
            } else {
                if (isAutoplaying) {
                    stopAutoplay(true);
                } else {
                    targetAngle = calculateAdjustedTargetAngle(-currentItemIndex * anglePerItem);
                    applyCarouselRotation(targetAngle, false);
                    startAutoplay();
                }
            }
        });
    }

    function toggleZoom(itemElement) {
        if (isDragging || didDrag) return;
        if (zoomTimeoutId) { clearTimeout(zoomTimeoutId); zoomTimeoutId = null;}
        if (isZoomed && itemElement === currentlyZoomedItemElement) {
            itemElement.classList.remove('is-zoomed');
            itemElement.style.transform = originalItemTransforms[parseInt(itemElement.dataset.index)];
            isZoomed = false;
            currentlyZoomedItemElement = null;
            sceneElement.style.zIndex = Z_INDEX_SCENE_DEFAULT;
        } else if (!isZoomed && itemElement.classList.contains('is-active')) {
            stopAutoplay(true);
            isZoomed = true;
            currentlyZoomedItemElement = itemElement;
            sceneElement.style.zIndex = Z_INDEX_SCENE_ZOOMED;
            zoomTimeoutId = setTimeout(() => {
                if (isZoomed && itemElement === currentlyZoomedItemElement) {
                    const itemIndex = parseInt(itemElement.dataset.index);
                    const baseTransform = originalItemTransforms[itemIndex];
                    const currentZoomScale = getComputedStyle(document.documentElement).getPropertyValue('--zoom-scale').trim();
                    const currentZoomTranslateZ = getComputedStyle(document.documentElement).getPropertyValue('--zoom-translateZ').trim();
                    itemElement.style.transform = `${baseTransform} translateZ(${currentZoomTranslateZ}) scale(${currentZoomScale})`;
                    itemElement.classList.add('is-zoomed');
                }
                zoomTimeoutId = null;
            }, 50);
        }
    }

    function navigate(direction) {
        if (isDragging || didDrag) return;
        if (isZoomed && currentlyZoomedItemElement) {
            toggleZoom(currentlyZoomedItemElement);
        }
        stopAutoplay();
        let nextIndex = (currentItemIndex + direction + numItems) % numItems;
        currentItemIndex = nextIndex;
        targetAngle = calculateAdjustedTargetAngle(-currentItemIndex * anglePerItem);
        applyCarouselRotation(targetAngle, true);
     }

    if (nextButton) nextButton.addEventListener('click', () => navigate(1));
    if (prevButton) prevButton.addEventListener('click', () => navigate(-1));

    function handleDragStart(e) {
        if (isZoomed) return;
        if (e.type === 'touchstart' && (e.target === sceneElement || e.target === carouselElement || carouselElement.contains(e.target))) {
            let el = e.target;
            let isItem = false;
            while(el && el !== sceneElement) {
                if (el.classList && el.classList.contains('carousel-item')) { isItem = true; break; }
                el = el.parentNode;
            }
            if (isItem) e.preventDefault();
        }
        didDrag = false;
        isDragging = true;
        sceneElement.classList.add('is-dragging');
        stopAutoplay();
        if (inertiaFrameID) { cancelAnimationFrame(inertiaFrameID); inertiaFrameID = null; }
        dragStartX = e.pageX || e.touches[0].pageX;
        dragLastX = dragStartX;
        dragStartAngle = currentRawAngle;
        dragVelocity = 0;
        carouselElement.style.transition = 'none';
    }

    function handleDragMove(e) {
        if (!isDragging || isZoomed) return;
        if (e.type === 'touchmove') e.preventDefault();
        const currentX = e.pageX || e.touches[0].pageX;
        const deltaXSinceStart = currentX - dragStartX;
        if (!didDrag && Math.abs(deltaXSinceStart) > DRAG_MOVEMENT_THRESHOLD) { didDrag = true; }
        const currentDragSensitivity = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--drag-sensitivity-factor'));
        const newAngle = dragStartAngle + (deltaXSinceStart * currentDragSensitivity);
        dragVelocity = currentX - dragLastX;
        dragLastX = currentX;
        applyCarouselRotation(newAngle, false);
    }

    const boundHandleDragMove = handleDragMove.bind(this);
    const boundHandleDragEnd = handleDragEnd.bind(this);

    function handleDragEnd() {
        if (!isDragging || isZoomed) return;
        sceneElement.classList.remove('is-dragging');
        isDragging = false;
        if (didDrag) {
            const currentDragFriction = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--drag-friction'));
            if (Math.abs(dragVelocity) > 1.5) {
                if (inertiaFrameID) cancelAnimationFrame(inertiaFrameID);
                inertiaFrameID = requestAnimationFrame(function inertiaLoop() { applyInertia(currentDragFriction); });
            } else {
                snapToClosestItemAfterInteraction();
            }
        }
        setTimeout(() => { didDrag = false; }, 0);
    }

    function applyInertia(friction) {
        if (isDragging || isZoomed) {
            if (inertiaFrameID) cancelAnimationFrame(inertiaFrameID);
            inertiaFrameID = null;
            return;
        }
        const currentDragSensitivity = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--drag-sensitivity-factor'));
        let newAngle = currentRawAngle + (dragVelocity * currentDragSensitivity * 0.8);
        dragVelocity *= friction;
        applyCarouselRotation(newAngle, false);
        if (Math.abs(dragVelocity) > 0.5) {
            inertiaFrameID = requestAnimationFrame(function inertiaLoop() { applyInertia(friction); });
        } else {
            inertiaFrameID = null;
            snapToClosestItemAfterInteraction();
        }
    }

    function snapToClosestItemAfterInteraction() {
        if (isDragging) return;
        let closestIndex = Math.round(-currentRawAngle / anglePerItem);
        currentItemIndex = (closestIndex % numItems + numItems) % numItems;
        targetAngle = calculateAdjustedTargetAngle(-currentItemIndex * anglePerItem);
        applyCarouselRotation(targetAngle, true);
    }
    
    sceneElement.addEventListener('mousedown', handleDragStart);
    sceneElement.addEventListener('touchstart', handleDragStart, { passive: false });
    document.addEventListener('mousemove', boundHandleDragMove);
    document.addEventListener('mouseup', boundHandleDragEnd);
    document.addEventListener('touchmove', boundHandleDragMove, { passive: false });
    document.addEventListener('touchend', boundHandleDragEnd);
    document.addEventListener('mouseleave', () => { if (isDragging) { handleDragEnd(); } });

    setupCarouselItems();
    if (numItems > 0) {
        targetAngle = calculateAdjustedTargetAngle(-currentItemIndex * anglePerItem);
        applyCarouselRotation(targetAngle, false);
        const isVerySmallMobileView = window.innerWidth <= 480;
        if (isVerySmallMobileView && options.disableAutoplayOnSmallMobile) {
            isAutoplaying = false;
            if (toggleAutoplayButton) { toggleAutoplayButton.textContent = 'Reanudar'; }
        } else {
            startAutoplay();
        }
    }
    return {
        destroy: () => { /* basic cleanup */ }
    };
}


// ÚNICO BLOQUE DOMContentLoaded PARA TODA LA LÓGICA DEPENDIENTE DEL DOM
document.addEventListener('DOMContentLoaded', () => {
    console.log("DOM completamente cargado y parseado."); // LOG INICIAL

    // Preloader
    const preloader = document.getElementById('preloader');
    if (preloader) {
        window.addEventListener('load', () => {
            document.body.classList.add('loaded');
            preloader.addEventListener('transitionend', () => {
                if (preloader.parentNode) {
                    preloader.parentNode.removeChild(preloader);
                }
            });
        });
    } else {
        console.warn("Elemento Preloader no encontrado.");
    }


    // Smooth scrolling para enlaces de navegación
    const navLinks = document.querySelectorAll('nav a[href^="#"], nav a[href^="index.html#"]'); // Modificado para incluir index.html#
    const header = document.querySelector('header');
    const headerHeight = header ? header.offsetHeight : 0;

    navLinks.forEach(link => {
        link.addEventListener('click', function(e) {
            const targetIdFull = this.getAttribute('href');
            
            // Si el enlace es a la misma página (empieza con solo #)
            if (targetIdFull.startsWith("#") && !targetIdFull.includes("index.html")) {
                e.preventDefault();
                const targetElement = document.querySelector(targetIdFull);
                if (targetElement) {
                    const targetPosition = targetElement.getBoundingClientRect().top + window.scrollY - headerHeight;
                    window.scrollTo({
                        top: targetPosition,
                        behavior: 'smooth'
                    });
                }
                // Cerrar menú móvil si está activo (asumiendo que 'nav' y 'menuToggle' están definidos más adelante)
                if (nav && nav.classList.contains('active') && menuToggle) {
                    nav.classList.remove('active');
                    menuToggle.setAttribute('aria-label', 'Abrir menú');
                    menuToggle.textContent = '☰';
                    document.body.classList.remove('modal-open');
                }
            }
            // Para enlaces a index.html#seccion, deja que el navegador maneje la navegación
            // pero cierra el menú si está abierto.
            else if (targetIdFull.includes("index.html#")) {
                 if (nav && nav.classList.contains('active') && menuToggle) {
                    nav.classList.remove('active');
                    menuToggle.setAttribute('aria-label', 'Abrir menú');
                    menuToggle.textContent = '☰';
                    document.body.classList.remove('modal-open');
                }
                // No prevenimos el default aquí para que navegue a index.html
            }
        });
    });

    // Toggle para menú móvil
    const menuToggle = document.querySelector('.menu-toggle');
    const nav = document.querySelector('nav');

    if (menuToggle && nav) {
        menuToggle.addEventListener('click', () => {
            nav.classList.toggle('active');
            if (nav.classList.contains('active')) {
                menuToggle.setAttribute('aria-label', 'Cerrar menú');
                menuToggle.textContent = '✕';
                document.body.classList.add('modal-open');
            } else {
                menuToggle.setAttribute('aria-label', 'Abrir menú');
                menuToggle.textContent = '☰';
                document.body.classList.remove('modal-open');
            }
        });
    }  else {
        if (!menuToggle) console.warn("Elemento menu-toggle no encontrado.");
        if (!nav) console.warn("Elemento nav no encontrado.");
    }
    
    // Año actual en el footer
    const currentYearSpan = document.getElementById('currentYear');
    if (currentYearSpan) {
        currentYearSpan.textContent = new Date().getFullYear();
    } else {
        console.warn("Elemento currentYear no encontrado.");
    }

    // Typewriter Effect
    const typewriterElement = document.getElementById('typewriter-text');
    if (typewriterElement) {
        const textToType = "Diseñadora Digital y Multimedia";
        let charIndex = 0;

        function typeWriter() {
            if (charIndex < textToType.length) {
                typewriterElement.textContent += textToType.charAt(charIndex);
                charIndex++;
                setTimeout(typeWriter, 90); // Velocidad de tipeo (milisegundos)
            } else {
                if (typewriterElement.classList) typewriterElement.classList.add('typing-done');
            }
        }

        const heroH1 = document.querySelector('#hero h1');
        if (heroH1) {
            heroH1.addEventListener('animationend', () => {
                const heroParagraph = document.querySelector('.hero-content p:not(.subtitle)');
                const heroButton = document.querySelector('.hero-content a.cta-button');

                // Iniciar el efecto de máquina de escribir inmediatamente
                // cuando la animación de H1 termina.
                if (charIndex === 0) typeWriter();

                // Animar el párrafo y el botón después de un breve retraso.
                // Este retraso permite que el typewriter comience a escribir un poco
                // antes de que el resto de los elementos aparezcan.
                setTimeout(() => {
                    if (heroParagraph) {
                        heroParagraph.classList.add('animate-hero-paragraph');
                    }
                    if (heroButton) {
                        heroButton.classList.add('animate-hero-button');
                    }
                }, 300); // Delay en milisegundos (0.3 segundos). Ajusta si es necesario.

            }, { once: true }); // Asegura que el listener se ejecute solo una vez.
        } else {
             console.warn("Elemento #hero h1 no encontrado para iniciar Typewriter. Iniciando Typewriter y animaciones con delay.");
             // Fallback si no se encuentra el H1
             const heroParagraph = document.querySelector('.hero-content p:not(.subtitle)');
             const heroButton = document.querySelector('.hero-content a.cta-button');

             setTimeout(typeWriter, 1800); // Iniciar typewriter con un delay

             setTimeout(() => {
                if (heroParagraph) heroParagraph.classList.add('animate-hero-paragraph');
                if (heroButton) heroButton.classList.add('animate-hero-button');
             }, 2100); // Animar párrafo y botón un poco después del inicio del typewriter (1800 + 300)
        }
    } else {
        // console.log("Elemento typewriter-text no encontrado en esta página.");
    }


    // Funcionalidad del Modal de Proyectos (si existe en la página)
    const portfolioItems = document.querySelectorAll('.portfolio-item');
    const modal = document.getElementById('projectModal');
    if (modal && portfolioItems.length > 0) {
        const modalImage = document.getElementById('modalImage');
        const modalTitle = document.getElementById('modalTitle');
        const modalDescription = document.getElementById('modalDescription');
        const modalLink = document.getElementById('modalLink');
        const closeButton = modal.querySelector('.close-button');

        portfolioItems.forEach(item => {
            item.addEventListener('click', () => {
                if(modalImage) modalImage.src = item.dataset.image;
                if(modalImage) modalImage.alt = "Imagen de " + item.dataset.title;
                if(modalTitle) modalTitle.textContent = item.dataset.title;
                if(modalDescription) modalDescription.textContent = item.dataset.description;
                
                if (item.dataset.link && item.dataset.link !== "#") {
                    if(modalLink) modalLink.href = item.dataset.link;
                    if(modalLink) modalLink.style.display = 'inline-block';
                } else {
                    if(modalLink) modalLink.style.display = 'none';
                }
                
                modal.style.display = 'block';
                document.body.classList.add('modal-open');
            });
        });

        function closeModal() {
            modal.style.display = 'none';
            document.body.classList.remove('modal-open');
        }

        if (closeButton) closeButton.addEventListener('click', closeModal);
        modal.addEventListener('click', (event) => {
            if (event.target === modal) closeModal();
        });
        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && modal.style.display === 'block') {
                closeModal();
            }
        });
    } else {
         // console.log("Modal de proyecto o portfolio items no encontrados en esta página.");
    }


    // Scroll to Top Button
    const scrollToTopBtn = document.getElementById('scrollToTopBtn');
    if (scrollToTopBtn) {
        window.addEventListener('scroll', () => {
            scrollToTopBtn.classList.toggle('visible', window.scrollY > 300);
        });
        scrollToTopBtn.addEventListener('click', (e) => {
            e.preventDefault();
            window.scrollTo({ top: 0, behavior: 'smooth' });
        });
    } else {
        console.warn("Elemento scrollToTopBtn no encontrado.");
    }

    // Simple Parallax Effect
    const parallaxElements = document.querySelectorAll('.parallax-element');
    if (parallaxElements.length > 0) {
        function simpleParallax() {
            const scrollY = window.scrollY;
            parallaxElements.forEach(el => {
                const speed = parseFloat(el.dataset.parallaxSpeed) || 0.1;
                const movement = -(scrollY * speed * 0.3);
                el.style.transform = `translateY(${movement}px) translateZ(0)`;
            });
        }
        window.addEventListener('scroll', simpleParallax, { passive: true });
        simpleParallax();
    }

    // Scroll Progress Indicator
    const scrollIndicator = document.getElementById('scrollIndicator');
    if (scrollIndicator) {
        function updateScrollIndicator() {
            const scrollTop = document.documentElement.scrollTop || document.body.scrollTop;
            const scrollHeight = document.documentElement.scrollHeight - document.documentElement.clientHeight;
            const scrolled = (scrollTop / scrollHeight) * 100;
            scrollIndicator.style.width = Math.min(scrolled, 100) + '%';
        }
        window.addEventListener('scroll', updateScrollIndicator, { passive: true });
        updateScrollIndicator();
    } else {
        console.warn("Elemento scrollIndicator no encontrado.");
    }

    // Testimonial Slider (si existe en la página)
    const testimonialItems = document.querySelectorAll('.testimonial-item');
    if (testimonialItems.length > 0) {
        const prevTestimonialBtn = document.querySelector('.prev-testimonial');
        const nextTestimonialBtn = document.querySelector('.next-testimonial');
        let currentTestimonialIndex = 0;
        let testimonialInterval;

        function showTestimonial(index) {
            testimonialItems.forEach((item, i) => {
                item.classList.toggle('active', i === index);
            });
        }
        function nextTestimonial() {
            currentTestimonialIndex = (currentTestimonialIndex + 1) % testimonialItems.length;
            showTestimonial(currentTestimonialIndex);
        }
        function prevTestimonial() {
            currentTestimonialIndex = (currentTestimonialIndex - 1 + testimonialItems.length) % testimonialItems.length;
            showTestimonial(currentTestimonialIndex);
        }
        function startTestimonialAutoplay() {
            stopTestimonialAutoplay();
            testimonialInterval = setInterval(nextTestimonial, 7000);
        }
        function stopTestimonialAutoplay() {
            clearInterval(testimonialInterval);
        }

        showTestimonial(currentTestimonialIndex);
        startTestimonialAutoplay();
        if(nextTestimonialBtn) {
            nextTestimonialBtn.addEventListener('click', () => { nextTestimonial(); stopTestimonialAutoplay(); });
        }
        if(prevTestimonialBtn){
            prevTestimonialBtn.addEventListener('click', () => { prevTestimonial(); stopTestimonialAutoplay(); });
        }
    } else {
        // console.log("Slider de testimonios no encontrado en esta página.");
    }


    // Animaciones al hacer scroll (Intersection Observer)
    const revealElements = document.querySelectorAll(
        'section h2, .about-content > *, .process-step, .portfolio-item, .skills-list li, .testimonial-slider, #contact > .container > p, #contact > .container > .cta-button, .social-links'
    );
    if (revealElements.length > 0) {
        const revealObserverOptions = { threshold: 0.1, rootMargin: "0px 0px -50px 0px" };
        const revealObserver = new IntersectionObserver((entries, observer) => {
            entries.forEach(entry => {
                if (entry.isIntersecting) {
                    entry.target.style.opacity = '1';
                    entry.target.style.transform = 'translateY(0)';
                    observer.unobserve(entry.target);
                }
            });
        }, revealObserverOptions);
        revealElements.forEach(el => {
            el.style.opacity = '0';
            el.style.transform = 'translateY(40px)';
            el.style.transition = 'opacity 0.8s cubic-bezier(0.175, 0.885, 0.32, 1.275), transform 0.8s cubic-bezier(0.175, 0.885, 0.32, 1.275)';
            revealObserver.observe(el);
        });
    }

    // Lógica del Flipbook
    const flipbookElement = document.querySelector('.book-section > .container');
    if (flipbookElement) {
        const pages = flipbookElement.querySelectorAll(':scope > .right');
        if (pages.length > 0) {
            let currentTopZ = pages.length + 1;
            pages.forEach((page, index) => {
                page.style.zIndex = pages.length - index;
                page.addEventListener('click', function () {
                    if (this.classList.contains('flip')) {
                        this.classList.remove('flip');
                        this.style.zIndex = pages.length - Array.from(pages).indexOf(this);
                    } else {
                        this.classList.add('flip');
                        this.style.zIndex = currentTopZ++;
                    }
                });
            });
        }
    } else {
        // console.log("Elemento de Flipbook no encontrado en esta página.");
    }

    // Funcionalidad de Zoom del Flipbook
    const bookSection = document.querySelector('.book-section');
    const flipbookZoomInBtn = document.getElementById('flipbook-zoom-in-btn');
    const flipbookZoomOutBtn = document.getElementById('flipbook-zoom-out-btn');
    const bodyElement = document.body;

    if (bookSection && flipbookZoomInBtn && flipbookZoomOutBtn && bodyElement) {
        flipbookZoomInBtn.addEventListener('click', () => {
            bookSection.classList.add('zoomed');
            bodyElement.classList.add('flipbook-zoomed-active');
        });
        flipbookZoomOutBtn.addEventListener('click', () => {
            bookSection.classList.remove('zoomed');
            bodyElement.classList.remove('flipbook-zoomed-active');
        });
        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && bookSection.classList.contains('zoomed')) {
                flipbookZoomOutBtn.click();
            }
        });
        bookSection.addEventListener('click', function(event) {
            if (bookSection.classList.contains('zoomed') && event.target === bookSection) {
                flipbookZoomOutBtn.click();
            }
        });
    } else {
        // console.log("Elementos para zoom de Flipbook no encontrados/completos.");
    }

    // Inicialización de Carruseles
    console.log("Intentando inicializar carruseles...");
    // --- IMPORTANTE: REEMPLAZA ESTAS RUTAS CON LAS TUYAS ---
    const carousel1Images = [ // Carrusel original, asegúrate que 'dvdm/moc/' sea correcto
        'dvdm/moc/l1.avif', 'dvdm/moc/l2.avif', 'dvdm/moc/l3.avif',
        'dvdm/moc/l4.avif', 'dvdm/moc/l5.avif', 'dvdm/moc/l6.avif', 'dvdm/moc/l7.avif',
    ];
    const carousel2Images = [ // Para project-mockups-2 ("Otros Mockups / Poemas")
        'lu/o1.avif', 
        'lu/o2.avif', 
        'lu/o3.avif',
		       'lu/o4.avif',
		       'lu/o5.avif',
		       'lu/o6.avif',
		       'lu/o7.avif',
		       'lu/o8.avif',
    ];
    const carousel3Images = [ // Para project-mockups-3 ("Más Mockups / Arte")
        'lu/p1.avif', 
        'lu/p2.avif', 
        'lu/p3.avif', 
		'lu/p4.avif', 
        'lu/p5.avif', 
        'lu/p6.avif', 
        'lu/p7.avif', 
		        'lu/p8.avif', 


    ];
    // --- FIN DE RUTAS A REEMPLAZAR ---


    if (document.getElementById('scene')) {
      console.log("Inicializando carrusel 'scene'");
      createCarouselInstance({
          sceneId: 'scene', carouselId: 'carousel', prevButtonId: 'prev-button',
          toggleAutoplayButtonId: 'toggle-autoplay-button', nextButtonId: 'next-button',
          imagesArray: carousel1Images, disableAutoplayOnSmallMobile: true
      });
    }
    if (document.getElementById('scene2')) {
      console.log("Inicializando carrusel 'scene2' (Poemas)");
      createCarouselInstance({
          sceneId: 'scene2', carouselId: 'carousel2', prevButtonId: 'prev-button2',
          toggleAutoplayButtonId: 'toggle-autoplay-button2', nextButtonId: 'next-button2',
          imagesArray: carousel2Images, disableAutoplayOnSmallMobile: true
      });
    }
    if (document.getElementById('scene3')) {
      console.log("Inicializando carrusel 'scene3' (Arte)");
      createCarouselInstance({
          sceneId: 'scene3', carouselId: 'carousel3', prevButtonId: 'prev-button3',
          toggleAutoplayButtonId: 'toggle-autoplay-button3', nextButtonId: 'next-button3',
          imagesArray: carousel3Images, disableAutoplayOnSmallMobile: true
      });
    }

    // Lógica de los botones "Ver Arte" / "Ver Poemas"
    console.log("Configurando botones 'Ver Arte' / 'Ver Poemas'...");
    const showArtButton = document.getElementById('show-art-btn');
    const showPoemsButton = document.getElementById('show-poems-btn');
    const artSection = document.getElementById('project-mockups-3');    // Corresponde a "Más Mockups (Ejemplo 2)"
    const poemsSection = document.getElementById('project-mockups-2'); // Corresponde a "Otros Mockups (Ejemplo 1)"

    if (showArtButton && artSection) {
        console.log("Botón 'Ver Arte' y sección de arte encontrados.");
        showArtButton.addEventListener('click', () => {
            console.log("'Ver Arte' clickeado");
            // Ocultar la otra sección si está visible
            if (poemsSection) {
                console.log("Asegurando que la sección de poemas esté oculta.");
                poemsSection.style.display = 'none'; 
                // No es necesario volver a añadir 'initially-hidden' aquí si no se va a reutilizar
                // la clase para ocultar de nuevo programáticamente de forma que !important sea necesario.
            }
            
            // Mostrar la sección de arte
            console.log("Mostrando sección de arte");
            artSection.classList.remove('initially-hidden'); // <-- CAMBIO CLAVE
            artSection.style.display = 'block'; // Asegura que sea 'block'
            artSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
    } else {
        if (!showArtButton) console.error("Botón 'show-art-btn' NO encontrado!");
        if (!artSection) console.error("Sección 'project-mockups-3' (arte) NO encontrada!");
    }

    if (showPoemsButton && poemsSection) {
        console.log("Botón 'Ver Poemas' y sección de poemas encontrados.");
        showPoemsButton.addEventListener('click', () => {
            console.log("'Ver Poemas' clickeado");
            // Ocultar la otra sección si está visible
            if (artSection) {
                console.log("Asegurando que la sección de arte esté oculta.");
                artSection.style.display = 'none';
            }

            // Mostrar la sección de poemas
            console.log("Mostrando sección de poemas");
            poemsSection.classList.remove('initially-hidden'); // <-- CAMBIO CLAVE
            poemsSection.style.display = 'block'; // Asegura que sea 'block'
            poemsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
    } else {
        if (!showPoemsButton) console.error("Botón 'show-poems-btn' NO encontrado!");
        if (!poemsSection) console.error("Sección 'project-mockups-2' (poemas) NO encontrada!");
    }
    console.log("Fin de la configuración de botones.");
	
	// --- INICIO: Lógica para recargar en cambio de orientación ---
console.log("Configurando listener para cambio de orientación...");

let currentOrientation = window.matchMedia("(orientation: portrait)").matches ? "portrait" : "landscape";

function handleOrientationChange() {
    const newOrientation = window.matchMedia("(orientation: portrait)").matches ? "portrait" : "landscape";
    
    if (newOrientation !== currentOrientation) {
        console.log(`Orientación cambiada de ${currentOrientation} a ${newOrientation}. Recargando página...`);
        currentOrientation = newOrientation; // Actualiza antes de recargar
        window.location.reload();
    }
}

if ('orientation' in window) { 
    window.addEventListener('orientationchange', handleOrientationChange);
    console.log("Listener 'orientationchange' añadido.");
} else {
    window.addEventListener('resize', handleOrientationChange);
    console.log("Listener 'resize' añadido como fallback para 'orientationchange'.");
}
// --- FIN: Lógica para recargar en cambio de orientación ---

}); // FIN DEL ÚNICO BLOQUE DOMContentLoaded