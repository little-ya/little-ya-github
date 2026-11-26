<template>
    <div class="post-item bg-[white] py-[10px] box-border mb-[8px]"
        @click="$router.push({ name: 'postDetail', params: { id: props.item.id } })">
        <!-- 用户信息 -->
        <div
            class="user-info-box flex flex-row items-center box-border border-0 border-b border-solid border-gray-200 px-[10px] py-[8px]">
            <img v-lazy="BASE_URL + props.item.avatar"
                class="w-[30px] h-[30px] rounded-full" alt="">
            <span class="ml-[10px]">{{ props.item.nick_name }}</span>
        </div>
        <!-- 内容 -->
        <div class="post-content leading[1.7] text-[14px] indent-[2em] box-border p-[10px]">
            <div>{{ props.item.post_content }}</div>
            <div class="post-img-box mt-[10px]"
                :style="{ '--img-count': props.item.postImgList.length > 3 ? 3 : props.item.postImgList.length }">
                <img
                    v-for="(imgItem, imgIndex) in props.item.postImgList" :key="imgItem.id"
                    v-lazy="BASE_URL + imgItem.img_url" alt=""
                    @click.stop="previewCurrentImg(props.item.postImgList, imgIndex)">
            </div>
        </div>
        <!-- 评论，点赞，分享 -->
        <div class="flex flex-row justify-around items-center text-[12px] mt-[5px]">
            <div class="flex flex-row items-center" @click.stop="setPraised">
                <Icon name="good-job" size="20px" class="mr-[5px]" v-if="item.isPraise === true" color="#FF0000" />
                <Icon name="good-job-o" size="20px" class="mr-[5px]" v-else />
                {{ props.item.praise_count }}
            </div>
            <div class="flex flex-row items-center" @click.stop="setHated">
                <Icon name="good-job" style="transform: rotateZ(180deg);" size="20px" class="mr-[5px]"
                    v-if="item.isHate === true" color="#FF0000" />
                <Icon name="good-job-o" style="transform: rotateZ(180deg);" size="20px" class="mr-[5px]" v-else />
                {{ props.item.hate_count }}
            </div>
            <div class="flex flex-row items-center">
                <Icon name="comment-o" size="20px" class="mr-[5px]" />
                {{ props.item.comment_count }}
            </div>
            <div class="flex flex-row items-center">
                <Icon name="share-o" size="20px" class="mr-[5px]" />
                18
            </div>
        </div>
    </div>
</template>
<script setup>
import { defineProps, ref, inject } from "vue";
import { Tabs, Tab, Icon, showToast, showImagePreview } from "vant";
import API from "@/API";
import userInfoStore from "@/store/userInfoStore";
import { useRouter } from "vue-router";
const BASE_URL = inject("BASE_URL");
const router = useRouter();
const _userInfoStore = userInfoStore()
const props = defineProps({
    item: {
        type: Object,
        required: true,
    }
});
// 点赞
const setPraised = () => {
    // 如果登陆了
    if (_userInfoStore.token) {
        // 没有点赞,就将点赞数增加
        if (props.item.isPraise != true) {
            API.postInfo.setPraised(props.item.id)
                .then(result => {
                    props.item.praise_count = result.data.praise_count;
                    props.item.isPraise = true;
                })
        }
    }
    else {
        showToast("你还没有登录，请先登录");
        router.push({
            name: "login"
        })
    }
}
// 点击踩
const setHated = () => {
    // 如果登陆了
    if (_userInfoStore.token) {
        // 踩了,就将踩数增加
        if (props.item.isHate != true) {
            API.postInfo.setHated(props.item.id)
                .then(result => {
                    props.item.hate_count = result.data.hate_count;
                    props.item.isHate = true;
                })
        }
    }
    else {
        showToast("你还没有登录，请先登录");
        router.push({
            name: "login"
        })
    }
}


// 图片预览
const previewCurrentImg = (postImgList, imgIndex) => {
    let imgList = postImgList.map(item => BASE_URL + item.img_url);
    showImagePreview({
        images: imgList,
        startPosition: imgIndex
    })
}
</script>
<style scoped lang="scss">
.post-img-box {
    display: grid;
    grid-template-columns: repeat(var(--img-count), 1fr);
    grid-gap: 5px;

    img {
        width: 100%;
        aspect-ratio: 1/1;
        object-fit: cover;
    }
}
</style>