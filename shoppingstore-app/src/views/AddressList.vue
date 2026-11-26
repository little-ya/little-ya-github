<!--
 * @Author: zhangya 1069615357@qq.com
 * @Date: 2024-03-14 22:43:22
 * @LastEditors: zhangya 1069615357@qq.com
 * @LastEditTime: 2024-04-10 16:59:12
 * @FilePath: \shoppingstore-app\src\views\NewAddress.vue
 * @Description: 这是默认设置,请设置`customMade`, 打开koroFileHeader查看配置 进行设置: https://github.com/OBKoro1/koro1FileHeader/wiki/%E9%85%8D%E7%BD%AE
-->
<template>
  <page-view class="flex flex-col">
    <div
      class="h-[45px] px-[10px] box-border flex justify-between items-center"
    >
      <Icon size="18" name="arrow-left" @click="router.back()" />
      <div class="flex-1 text-[16px] font-bold flex justify-center">
        地址列表
      </div>
    </div>
    <div class="flex-1 px-[10px] bg-white overflow-y-auto overflow-x-hidden">
      <div
        v-for="(item, index) in formData"
        :key="item.id"
        data-type="0"
        class="px-[10px] box-border py-[14px] item-address"
      >
        <div
          class="flex justify-between items-center"
          @touchstart.capture="touchStart"
          @touchend.capture="touchEnd"
        >
          <div @click="oneself(item, index)">
            <div>
              <Icon
                v-if="item.is_checked === 1"
                class="mr-[5px]"
                name="success"
                color="#ea3f49"
              />
              <span
                v-if="item.is_default_address === 1"
                class="text-white bg-black text-[12px] p-[2px] rounded-[3px] mr-[5px]"
                >默认</span
              >
              <span class="font-bold pr-[5px]">{{ item.receiver_name }}</span>
              <span class="telephone">{{
                item.receiver_phone.replace(/(\d{3})\d{4}(\d{4})/, "$1****$2")
              }}</span>
            </div>
            <div class="mt-[5px] flex justify-between">
              <div class="text-ellipsis">
                {{ item.province }}
                <span class="ml-[5px]">{{ item.city }}</span>
                <span class="ml-[5px]">{{ item.area }}</span>
                <span class="ml-[5px]">{{ item.address_detail }}</span>
              </div>
            </div>
          </div>
          <Icon size="18px" name="edit" @click="editAddress(item.id)" />
        </div>
        <div
          class="w-[64px] h-[full] flex justify-center items-center bg-primaryColor text-white moveBtn"
          @click="remove(item.id)"
        >
          删除
        </div>
      </div>
    </div>
    <div class="h-[55px] bg-white px-[20px] pt-[5px] item-switch">
      <Button
        class="bg-primaryColor rounded-[25px] text-[white] w-full"
        @click="addNewAdress"
      >
        添加新地址
      </Button>
    </div>
  </page-view>
</template>

<script setup>
import PageView from "@/components/PageView.vue";
import { Icon, Button, showNotify, showConfirmDialog } from "vant";
import { useRouter } from "vue-router";
import { ref } from "vue";
import API from "@/API";
const router = useRouter();
const formData = ref([]);
// 获取地址列表
const getAdressList = () => {
  API.userAddress.getAllListForUser().then((res) => {
    formData.value = res.data;
  });
};
getAdressList();

// 添加新地址
const addNewAdress = () => {
  router.push({
    name: "newAddress",
  });
};

// 编辑地址
const editAddress = (id) => {
  router.push({
    name: "newAddress",
    query: {
      id,
    },
  });
};

const startX = ref(0); // 开始滑动位置
const endX = ref(0); // 滑动结束位置
// 开始滑动
const touchStart = (e) => {
  // 记录初始位置
  startX.value = e.touches[0].clientX;
};

// 滑动结束
const touchEnd = (e) => {
  // 当前滑动的父级元素
  let parentElement = e.currentTarget.parentElement;
  // 记录结束位置
  endX.value = e.changedTouches[0].clientX;
  // 左滑大于30距离删除出现
  if (parentElement.dataset.type == 0 && startX.value - endX.value > 30) {
    restSlide();
    parentElement.dataset.type = 1;
  }
  // 右滑
  if (parentElement.dataset.type == 1 && startX.value - endX.value < -30) {
    restSlide();
    parentElement.dataset.type = 0;
  }
  startX.value = 0;
  endX.value = 0;
};

//判断当前是否有滑块处于滑动状态
const checkSlide = () => {
  let listItems = document.querySelectorAll(".item-address");
  for (let i = 0; i < listItems.length; i++) {
    if (listItems[i].dataset.type == 1) {
      return true;
    }
  }
  return false;
};

//复位滑动状态
const restSlide = () => {
  let listItems = document.querySelectorAll(".item-address");
  // 复位
  for (let i = 0; i < listItems.length; i++) {
    listItems[i].dataset.type = 0;
  }
};

// 向左滑动出现删除按钮时，点击商品信息区域取消删除
const oneself = (item, index) => {
  if (checkSlide()) {
    restSlide();
  } else {
    // 点击商品信息弹出弹框
    console.log("点击当前商品触发事件...");
    item.is_checked = 1;
    API.userAddress.edit({ ...item }).then(() => {
      getAdressList();
      router.back();
    });
  }
};

//删除数据信息
const remove = (id) => {
  // 复位
  restSlide();
  showConfirmDialog({
    message: `确认删除此地址吗？`,
  })
    .then(() => {
      API.userAddress.deleteById({ id }).then((res) => {
        showNotify({
          type: "success",
          message: "删除成功",
        });
        getAdressList();
      });
    })
    .catch(() => {
      console.log("用户取消了操作");
    });
};
</script>
<script>
export default {
  name: "AddressList",
};
</script>

<style lang="scss" scoped>
.item-switch {
  border-top: 1px solid #f5f6f7;
}
.telephone {
  color: #adadad;
  font-size: 12px;
}
.text-ellipsis {
  overflow: hidden;
  text-overflow: ellipsis;
  /* 将对象作为弹性伸缩盒子模型显示 */
  display: -webkit-box;
  /* 限制在一个块元素显示的文本的行数 */
  /* -webkit-line-clamp 其实是一个不规范属性，使用了WebKit的CSS扩展属性，该方法适用于WebKit浏览器及移动端；*/
  -webkit-line-clamp: 2;
  /* 设置或检索伸缩盒对象的子元素的排列方式 */
  -webkit-box-orient: vertical;
}

.item-address {
  /* 全部样式 0.2秒 缓动*/
  transition: all 0.2s;
  position: relative;
  border-bottom: 1px solid #f6f6f6;
  .moveBtn {
    position: absolute;
    top: 0px;
    right: -75px;
    bottom: 0;
    border-radius: 0 5px 5px 0;
  }
}
/* =0隐藏 */
.item-address[data-type="0"] {
  transform: translate3d(0, 0, 0);
}

/* =1显示 */
.item-address[data-type="1"] {
  /* -64px 设置的越大可以左滑的距离越远，最好与下面删除按钮的宽度以及定位的距离设置一样的值*/
  transform: translate3d(-64px, 0, 0);
}
</style>
