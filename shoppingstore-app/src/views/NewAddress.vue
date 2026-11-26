<!--
 * @Author: zhangya 1069615357@qq.com
 * @Date: 2024-03-14 22:43:22
 * @LastEditors: zhangya 1069615357@qq.com
 * @LastEditTime: 2024-04-19 09:00:16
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
        {{ route.query.id ? "编辑地址" : "创建新地址" }}
      </div>
    </div>
    <div class="flex-1 overflow-auto bg-gray-100">
      <Form
        ref="loginForm"
        class="h-full flex flex-col justify-between"
        @submit="saveAddress"
      >
        <div
          class="bg-white rounded-[10px] px-[10px] box-border mt-[10px] mx-[6px]"
        >
          <Cell-group inset>
            <Field
              v-model="formData.receiver_name"
              name="receiver_name"
              label="收货人"
              placeholder="姓名"
              :rules="[{ required: true, message: '请填写姓名' }]"
            />
            <Field
              v-model="formData.receiver_phone"
              name="receiver_phone"
              label="联系电话"
              placeholder="手机号码"
              :rules="[{ required: true, message: '请填写联系电话' }]"
            />
            <Field
              v-model="threeAddress"
              is-link
              readonly
              name="area"
              label="所在地区"
              placeholder="省、市、区"
              @click="showArea = true"
              :rules="[{ required: true, message: '请填写所在地区' }]"
            >
            </Field>
            <Field
              v-model="formData.address_detail"
              name="address_detail"
              label="详细地址"
              rows="3"
              autosize
              type="textarea"
              placeholder="小区、门牌号等"
              :rules="[{ required: true, message: '请填写详细地址' }]"
            />
          </Cell-group>
          <div
            class="flex justify-between mx-[30px] py-[10px] box-border item-switch"
          >
            <span class="text-[14px]">是否设置为默认地址</span>
            <Switch
              v-model="formData.is_default_address"
              size="18px"
              :active-value="1"
              :inactive-value="0"
            />
          </div>
        </div>

        <div class="h-[55px] bg-white px-[20px] pt-[5px]">
          <Button
            class="bg-primaryColor rounded-[25px] text-[white] w-full"
            native-type="submit"
          >
            保存地址
          </Button>
        </div>
      </Form>
    </div>
    <Popup style="height: 70%" v-model:show="showArea" round position="bottom">
      <Area
        :area-list="areaList"
        @confirm="onConfirm"
        @cancel="showArea = false"
      />
    </Popup>
  </page-view>
</template>

<script setup>
import PageView from "@/components/PageView.vue";
import {
  Icon,
  Field,
  Form,
  Button,
  CellGroup,
  Popup,
  Area,
  Switch,
  showNotify,
} from "vant";
import { useRouter, useRoute } from "vue-router";
import { reactive, ref, onMounted } from "vue";
import { areaList } from "@vant/area-data";
import API from "@/API";
const router = useRouter();
const route = useRoute();
const formData = reactive({
  id: "",
  receiver_name: "",
  receiver_phone: "",
  is_default_address: 0,
  province: "",
  city: "",
  area: "",
  address_detail: "",
  is_checked: 0,
});
const showArea = ref(false);
const threeAddress = ref("");

onMounted(() => {
  if (route.query.id) {
    getDetail(route.query.id);
  }
});

// 编辑时详情
const getDetail = (id) => {
  API.userAddress.getDetailById(id).then((res) => {
    Object.assign(formData, res.data);
    threeAddress.value =
      res.data.province + "/" + res.data.city + "/" + res.data.area;
  });
};

// 地址选择
const onConfirm = ({ selectedValues, selectedOptions, selectedIndexes }) => {
  showArea.value = false;
  formData.province = selectedOptions[0].text;
  formData.city = selectedOptions[1].text;
  formData.area = selectedOptions[2].text;
  threeAddress.value = selectedOptions.map((item) => item.text).join("/");
};
// 提交保存地址
const saveAddress = () => {
  const api = route.query.id ? API.userAddress.edit : API.userAddress.add;
  api({ ...formData })
    .then((res) => {
      showNotify({
        type: "success",
        message: "保存成功",
      });
      router.back();
    })
    .catch((err) => {
      console.log(err);
    });
};
</script>
<script>
export default {
  name: "NewAddress",
};
</script>

<style lang="scss" scoped>
.item-switch {
  border-top: 1px solid #f5f6f7;
}
</style>
