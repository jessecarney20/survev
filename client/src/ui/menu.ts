import $ from "jquery";
import { device } from "../device.ts";
import { helpers } from "../helpers.ts";
import type { InputBinds, InputBindUi } from "../inputBinds.ts";
import { setupGuide } from "./guide.ts";
import type { Localization } from "./localization.ts";
import { MenuModal } from "./menuModal.ts";

function createToast(
    text: string,
    container: JQuery<HTMLElement>,
    parent: JQuery<HTMLElement>,
    event: JQuery.ClickEvent,
) {
    const copyToast = $("<div/>", {
        class: "copy-toast",
        html: text,
    });
    container.append(copyToast);
    copyToast.css({
        left: event.pageX - parseInt(copyToast.css("width")) / 2,
        top: parent.offset()!.top,
    });
    copyToast.animate(
        {
            top: "-=25",
            opacity: 1,
        },
        {
            queue: false,
            duration: 300,
            complete: function() {
                $(this).fadeOut(250, function() {
                    $(this).remove();
                });
            },
        },
    );
}
function setupModals(inputBinds: InputBinds, inputBindUi: InputBindUi, localization: Localization) {
    const startMenuWrapper = $("#start-menu");
    setupGuide(inputBinds, localization);
    const teamMobileLink = $("#team-mobile-link");
    const teamMobileLinkDesc = $("#team-mobile-link-desc");
    const teamMobileLinkWarning = $("#team-mobile-link-warning");
    const teamMobileLinkInput = $("#team-link-input");
    const socialShareBlock = $("#social-share-block");
    const newsBlock = $("#news-block");

    // Team mobile link
    $("#btn-join-team").on("click", () => {
        $("#server-warning").css("display", "none");
        teamMobileLinkInput.val("");
        teamMobileLink.css("display", "block");
        teamMobileLinkDesc.css("display", "block");
        teamMobileLinkWarning.css("display", "none");
        startMenuWrapper.css("display", "none");
        newsBlock.css("display", "none");
        socialShareBlock.css("display", "none");
        $("#right-column").css("display", "none");
        teamMobileLinkInput.trigger("focus");
        return false;
    });
    $("#btn-team-mobile-link-leave").on("click", () => {
        teamMobileLink.css("display", "none");
        teamMobileLinkInput.val("");
        startMenuWrapper.css("display", "block");
        newsBlock.css("display", "block");
        socialShareBlock.css("display", "block");
        $("#right-column").css("display", "block");
        return false;
    });

    // Auto submit link or code on enter
    $("#team-link-input").on("keypress", (e) => {
        if (e.key === "Enter") {
            $("#btn-team-mobile-link-join").trigger("click");
            e.target.blur();
        }
    });

    // Blur name input on enter
    $("#player-name-input-solo").on("keypress", (e) => {
        if (e.key === "Enter") {
            e.target.blur();
        }
    });

    // Scroll to name input on mobile
    if (device.mobile && device.os != "ios") {
        $("#player-name-input-solo").on("focus", function() {
            if (device.isLandscape) {
                const height = device.screenHeight;
                const offset = height <= 282 ? 18 : 36;
                document.body.scrollTop = $(this).offset()!.top - offset;
            }
        });
        $("#player-name-input-solo").on("blur", () => {
            document.body.scrollTop = 0;
        });
    }

    // Modals
    const startBottomRight = $("#start-bottom-right");
    const startTopLeft = $("#start-top-left");
    const startTopRight = $("#start-top-right");

    // Keybind Modal
    const modalKeybind = new MenuModal($("#ui-modal-keybind"));
    modalKeybind.onShow(() => {
        startBottomRight.fadeOut(200);
        startTopRight.fadeOut(200);

        // Reset the share section
        $("#keys-share, #keybind-warning").prop("hidden", true);
        $("#keybind-code-input").val("");
        inputBindUi.refresh();
        $("#keys .js-keybind-list").scrollTop(0);
    });
    modalKeybind.onHide(() => {
        startBottomRight.fadeIn(200);
        startTopRight.fadeIn(200);
        inputBindUi.cancelBind();
    });
    $(".btn-keybind").on("click", () => {
        modalSettings.hide();
        modalKeybind.show();
        return false;
    });

    // Share button
    $(".js-btn-keybind-share").on("click", () => {
        const share = $("#keys-share");
        share.prop("hidden", !share.prop("hidden"));
    });

    // Copy keybind code
    $("#keybind-link").on("click", async (e) => {
        if (await helpers.copyTextToClipboard($("#keybind-link").text())) {
            createToast("Copied!", modalKeybind.selector, $("#keybind-link"), e);
        }
    });

    // Apply keybind code
    $("#keys-load").on("submit", (e) => {
        e.preventDefault();
        inputBindUi.cancelBind();
        const input = $("#keybind-code-input");
        const success = inputBinds.fromBase64(String(input.val()).trim());
        $("#keybind-warning").prop("hidden", success);
        if (success) {
            input.val("");
            inputBinds.saveBinds();
        }
        inputBindUi.refresh();
    });

    // Settings Modal
    const modalSettings = new MenuModal($("#modal-settings"));
    $(".btn-settings").on("click", () => {
        modalSettings.show();
        return false;
    });

    // Hamburger Modal
    const modalHamburger = new MenuModal($("#modal-hamburger"));
    modalHamburger.onShow(() => {
        startTopLeft.fadeOut(200);
    });
    modalHamburger.onHide(() => {
        startTopLeft.fadeIn(200);
    });
    $("#btn-hamburger").on("click", () => {
        modalHamburger.show();
        return false;
    });
    $(".modal-body-text").on("click", function() {
        const checkbox = $(this).siblings("input:checkbox");
        checkbox.prop("checked", !checkbox.is(":checked"));
        checkbox.trigger("change");
    });
    $("#force-refresh").on("click", () => {
        window.location.href = `/?t=${Date.now()}`;
    });
}
function onResize() {
    // Add styling specific to safari in browser
    if (device.os == "ios") {
        // iPhone X+ specific
        if (device.model == "iphonex") {
            if (device.isLandscape) {
                $(".main-volume-slider").css("width", "90%");
            } else {
                $(".main-volume-slider").css("width", "");
            }
        } else if (!window.navigator.standalone) {
            if (device.isLandscape) {
                $("#start-main-center").attr("style", "");
                $("#modal-customize .modal-content").attr("style", "");
            } else {
                $("#modal-customize .modal-content").css({
                    transform: "translate(-50%, -50%) scale(0.45)",
                    top: "38%",
                });
            }
        }
    }
    if (device.tablet) {
        // Temporarily remove the youtube links
        $("#featured-youtuber").remove();
        $(".btn-youtube").remove();
    }
    // (on phones it is in the settings: the corner has room for one button)
    const canFullScreen = helpers.canFullScreen();
    $(".btn-start-fullscreen").css("display", canFullScreen && !device.touch ? "block" : "none");
    $("#settings .btn-fullscreen-toggle").prop("hidden", !canFullScreen);
    // Set keybind button styling
    $(".btn-keybind").css("display", device.mobile ? "none" : "inline-block");
}

function applyMobileBrowserStyling(isTablet: boolean) {
    $("#team-hide-url").css("display", "none");
    if (isTablet) {
        $("#start-bottom-middle").addClass("start-bottom-middle-tablet");
    }
}

export default {
    setupModals,
    onResize,
    applyMobileBrowserStyling,
};
