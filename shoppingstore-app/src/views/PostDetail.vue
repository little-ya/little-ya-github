<template>
  <page-view class="flex flex-col">
    <NavBar title="帖子详细" left-arrow @click-left="$router.back()">
      <template #right>
        <Icon name="weapp-nav" size="18" />
      </template>
    </NavBar>
    <Skeleton title avatar :row="3" :loading="isLoading">
      <div class="flex-1 overflow-auto bg-[#F9F9F9]">
        <div ref="contentBox">
          <!-- 帖子信息 -->
          <div class="box-border p-[10px] bg-white">
            <div class="user-info-box flex flex-row box-border">
              <img
                :src="BASE_URL + postDetail.userInfo.avatar"
                class="w-[35px] h-[35px] rounded-full"
              />
              <div class="text-[12px] ml-[10px]">
                <div class="font-bold">{{ postDetail.userInfo.nick_name }}</div>
                <div class="mt-[4px] text-gray-500">
                  <span>2023-12-01</span>
                  <span class="ml-[10px]">1.6万次阅读</span>
                </div>
              </div>
            </div>
            <div class="post-content">
              <p class="leading-[1.7] text-[14px]">
                {{ postDetail.post_content }}
              </p>
              <img
                v-for="item in postDetail.imgList"
                :key="item.id"
                v-lazy="BASE_URL + item.img_url"
                class="max-w-full mt-[5px]"
                alt=""
              />
            </div>
          </div>

          <!-- 帖子评论 -->
          <div class="bg-white mt-[10px]">
            <div
              class="font-bold h-[45px] flex flex-row items-center px-[10px] box-border border-0 border-b border-solid border-gray-200"
            >
              评论
            </div>
            <!-- 每一个回复 -->
            <div
              class="flex flex-row box-border p-[10px] border-b border-dotted border-gray-300 border-0"
              v-for="item in commentInfoData.listData"
              :key="item.id"
            >
              <img
                crossorigin="anonymous"
                :src="BASE_URL + item.avatar"
                class="w-[35px] h-[35px] rounded-full"
                alt=""
              />
              <div class="flex-1 ml-[10px]">
                <div class="h-[35px] flex flex-row items-center text-[14px]">
                  <span class="font-bold text-gray-600">{{
                    item.nick_name
                  }}</span>
                  <span class="text-gray-400 ml-[4px]">{{
                    formDateTime(item.create_at)
                  }}</span>
                </div>
                <div class="text-[14px] leading-[1.7]">
                  {{ item.comment_text }}
                </div>
              </div>
            </div>
            <div
              class="flex flex-row justify-center py-[10px] bg-gray-100 text-[12px]"
              v-if="pageIndex < commentInfoData.pageCount"
              @click="getNextCommentInfo"
            >
              加载下一页
            </div>
          </div>
        </div>
      </div>
      <div
        class="h-[40px] py-[5px] px-[10px] border-t border-solid border-gray-300 border-0 flex flex-row"
      >
        <div
          class="w-[180px] h-full bg-[#F4F4F4] flex flex-row items-center px-[5px] box-border rounded-[6px]"
        >
          <input
            type="text"
            v-model="comment_text"
            @keydown.enter="sendComment"
            placeholder="说点什么"
            class="text-[14px] w-full h-full border-none bg-transparent"
          />
          <Icon
            name="smile-o"
            size="22"
            @click.stop="isShowEmoji = !isShowEmoji"
          ></Icon>
        </div>
        <div class="flex flex-row justify-around flex-1">
          <div class="flex flex-col items-center justify-evenly">
            <Icon name="good-job-o" size="22px"></Icon>
            <span class="text-[12px]">{{ praise_count }}</span>
          </div>
          <div class="flex flex-col items-center justify-evenly">
            <Icon name="comment-o" size="22px"></Icon>
            <span class="text-[12px]">{{ commentInfoData.totalCount }}</span>
          </div>
          <div class="flex flex-col items-center justify-evenly">
            <Icon name="star-o" size="22px"> </Icon>
            <span class="text-[12px]">10</span>
          </div>
          <div
            class="flex flex-col items-center justify-evenly"
            @click="isShareShow = true"
          >
            <Icon name="share-o" size="22px"></Icon>
            <span class="text-[12px]">分享</span>
          </div>
        </div>
      </div>
    </Skeleton>
    <transition
      enter-active-class="animate__animated animate__fadeInUp"
      leave-active-class="animate__animated animate__fadeOutDown"
      :duration="300"
    >
      <Emoji v-if="isShowEmoji" @choose="chooseEmoji"></Emoji>
    </transition>
  </page-view>
  <ShareSheet
    v-model:show="isShareShow"
    title="立即分享给好友"
    :options="shareOption"
    @select="onShareSelect"
  ></ShareSheet>
</template>
<script setup>
import API from "@/API";
import {
  NavBar,
  Icon,
  Skeleton,
  showLoadingToast,
  showNotify,
  closeToast,
  ShareSheet,
  showSuccessToast,
  showImagePreview,
  showConfirmDialog,
} from "vant";
import { ref, reactive, inject } from "vue";
import { useRoute, useRouter } from "vue-router";
import userInfoStore from "@/store/userInfoStore";
import formDateTime from "@/utils/formDateTime";
import useClipboard from "vue-clipboard3";
import QRCode from "qrcode";
import html2canvas from "html2canvas";
import Emoji from "@/components/Emoji.vue";
const _userInfoStore = userInfoStore();
const { toClipboard } = useClipboard;

const route = useRoute();
const router = useRouter();
const isLoading = ref(false);
const BASE_URL = inject("BASE_URL");
const postDetail = ref(null);

const praise_count = ref(0);

// 获取帖子信息的方法
const queryData = () => {
  isLoading.value = true;
  return API.postInfo
    .findById(route.params.id)
    .then((result) => {
      if (result.data.praise) {
        praise_count.value = result.data.praise.split(",").length;
      } else {
        praise_count.value = 0;
      }
      postDetail.value = result.data;
      return Promise.resolve();
    })
    .finally(() => {
      isLoading.value = false;
    });
};
const pageIndex = ref(1);
const commentInfoData = reactive({
  listData: [],
  totalCount: 0,
  pageCount: 0,
});
// 获取评论详情的方法
const getCommentInfoList = () => {
  return API.commentInfo
    .getListByPage({
      post_id: route.params.id,
      pageIndex: pageIndex.value,
    })
    .then((result) => {
      commentInfoData.listData = result.data.listData;
      commentInfoData.totalCount = result.data.totalCount;
      commentInfoData.pageCount = result.data.pageCount;
      return Promise.resolve();
    });
};

const initData = () => {
  isLoading.value = true;
  Promise.all([queryData(), getCommentInfoList()]).then((result) => {
    isLoading.value = false;
  });
};
initData();

// 加载下一页评论
const getNextCommentInfo = () => {
  showLoadingToast({
    type: "loading",
    message: "正在加载",
    forbidClick: true,
  });
  API.commentInfo
    .getListByPage({
      post_id: route.params.id,
      pageIndex: pageIndex.value + 1,
    })
    .then((result) => {
      commentInfoData.listData.push(...result.data.listData);
      commentInfoData.totalCount = result.data.totalCount;
      commentInfoData.pageCount = result.data.pageCount;
      pageIndex.value = result.data.pageIndex;
    })
    .finally(() => {
      closeToast(true);
    });
};

const comment_text = ref("");
// 发送评论
const sendComment = () => {
  showLoadingToast({
    type: "loading",
    message: "正在发送评论",
    forbidClick: true,
  });
  API.commentInfo
    .add({
      post_id: route.params.id,
      comment_text: comment_text.value,
    })
    .then(() => {
      showNotify({
        type: "success",
        message: "评论成功",
      });

      pageIndex.value = 1;
      // 评论成功重新加载页面
      getCommentInfoList();
      comment_text.value = "";
    })
    .finally(() => {
      closeToast(true);
    });
};

// 分享功能
const isShareShow = ref(false);
const contentBox = ref(null);
const shareOption = [
  { name: "微信", icon: "wechat" },
  { name: "复制链接", icon: "link" },
  { name: "分享海报", icon: "poster" },
  { name: "二维码", icon: "qrcode" },
];

const onShareSelect = (option) => {
  isShareShow.value = false;
  if (option.name === "微信") {
  } else if (option.name === "复制连接") {
    let str = `我发现了一个非常好看的帖子，现在分享给你看一下，快打开后面的连接 ${location.href}`;
    toClipboard(str).then(() => {
      showSuccessToast("链接已复制，快去发给你的小伙伴吧");
    });
  } else if (option.name === "分享海报") {
    let audio = document.createElement("audio");
    //这里因为是在js里面使用路径 ，所以需要使用下面的方式导入
    audio.src = new URL("../assets/audio/camera.mp3", import.meta.url).href;
    audio.play();
    //通过html2canvas来实现网页截屏
    html2canvas(contentBox.value, {
      useCORS: true,
      scale: 1,
    }).then((canvas) => {
      //这里已经得到了canvas
      let ctx = canvas.getContext("2d");
      ctx.save();
      ctx.translate(canvas.width / 2, 300);
      ctx.rotate((-Math.PI * 2) / 8);
      ctx.textAlign = "center";
      ctx.fillStyle = "#f7504d";
      ctx.font = "56px 微软雅黑";
      ctx.fillText("张雅·电商平台", 0, 0);
      ctx.restore();

      showImagePreview({
        images: [canvas.toDataURL("image/png")],
        onClose() {
          showConfirmDialog({
            title: "请确定",
            message: "您要保存这个分享的海报吗？",
          })
            .then(() => {
              let a = document.createElement("a");
              a.href = canvas.toDataURL("image/png");
              a.download = "帖子分享.png";
              a.click();
            })
            .catch(() => {});
        },
      });
    });
  } else if (option.name === "二维码") {
    QRCode.toDataURL(location.href, {}, (error, url) => {
      if (error) {
      } else {
        //这个时候得到的url是一个base64
        showImagePreview({
          images: [url],
          onClose() {
            showConfirmDialog({
              title: "请确定",
              message: "您要保存这个分享的二维码吗？",
            })
              .then(() => {
                let a = document.createElement("a");
                a.href = url;
                a.download = "二维码.png";
                a.click();
              })
              .catch(() => {});
          },
        });
      }
    });
  }
};

// 表情包显示
const isShowEmoji = ref(false);
const chooseEmoji = (emoji) => {
  comment_text.value += emoji;
};
</script>
<style scoped></style>
